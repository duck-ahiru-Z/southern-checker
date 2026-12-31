import { createInterface } from "node:readline";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { readCapacity } from "./seat-page.mjs";
const pad = (n) => String(n).padStart(2, "0");

const data = JSON.parse(readFileSync("store/timetable.json", "utf8"));
if (
	process.env.SEAT_PROVIDER !== "ticketless" ||
	!process.env.OBSERVE_AUTHORIZED
)
	throw Error("disabled");
function params(date, number) {
	const up = Number(number) % 2 === 0;
	const train = data.table[up ? "up" : "down"][data.calendar[date]].find(
		(t) => String(t.number) === number,
	);
	const minute = train.times[up ? 2 : 0];
	const hh = pad(Math.floor(minute / 60)),
		mm = pad(minute % 60);

	return { date, number, hh, mm, up };
}
const browser = await chromium.launch();
try {
	const context = await browser.newContext({
		timezoneId: "Asia/Tokyo",
		locale: "ja-JP",
		serviceWorkers: "block",
	});
	async function observe(date, number) {
		const p = await context.newPage();
		let timing = null;
		p.on("response", (response) => {
			const req = response.request();
			if (
				timing ||
				req.resourceType() !== "document" ||
				req.frame() !== p.mainFrame()
			)
				return;
			const t = req.timing();
			timing = [
				t.connectStart < 0 ? -1 : Math.round(t.connectEnd - t.connectStart),
				Math.round(t.responseStart),
			];
		});
		let result;
		try {
			result = { code: 0, total: await readCapacity(p, params(date, number)) };
		} catch (e) {
			result = [41, 42, 43].includes(e.code)
				? { code: e.code, detail: e.message }
				: { code: 44 };
		} finally {
			await p.close().catch(() => {});
		}
		return { ...result, timing };
	}
	if (process.argv[2] === "--batch") {
		const lines = createInterface({ input: process.stdin, terminal: false });
		for await (const line of lines) {
			const { date, number } = JSON.parse(line);
			const result = await observe(date, number);
			console.log(JSON.stringify({ date, number, ...result }));
			if ([43, 44].includes(result.code)) break;
		}
	} else {
		const r = await observe(process.argv[2], process.argv[3]);
		if (r.code) {
			console.error(r.detail ?? "worker error");
			process.exitCode = r.code;
		} else console.log(r.total);
	}
} finally {
	await browser.close();
}
