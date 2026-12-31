import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { readCapacity } from "./seat-page.mjs";
const pad = (n) => String(n).padStart(2, "0");
const [date, number] = process.argv.slice(2);
const data = JSON.parse(readFileSync("store/timetable.json", "utf8"));
const up = Number(number) % 2 === 0;
const train = data.table[up ? "up" : "down"][data.calendar[date]].find(
	(t) => String(t.number) === number,
);
const minute = train.times[up ? 2 : 0];
const hh = pad(Math.floor(minute / 60)),
	mm = pad(minute % 60);
if (
	process.env.SEAT_PROVIDER !== "ticketless" ||
	!process.env.OBSERVE_AUTHORIZED
)
	throw Error("disabled");
const browser = await chromium.launch();
try {
	const p = await browser.newPage({
		timezoneId: "Asia/Tokyo",
		locale: "ja-JP",
		serviceWorkers: "block",
	});
	console.log(await readCapacity(p, { date, number, hh, mm, up }));
} catch (e) {
	if ([41, 42, 43].includes(e.code)) {
		console.error(e.message);
		process.exitCode = e.code;
	} else process.exitCode = 41;
} finally {
	await browser.close();
}
