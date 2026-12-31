import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const site = "https://www.club-nankai.jp";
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
let restricted = false;
let stage = "open";
try {
	const p = await browser.newPage({
		timezoneId: "Asia/Tokyo",
		locale: "ja-JP",
		serviceWorkers: "block",
	});
	p.setDefaultTimeout(25000);
	await p.route("**/*", (r) => {
		if (restricted || new URL(r.request().url()).origin !== site)
			return r.abort();
		return r.continue();
	});
	p.on("response", (r) => {
		if ([401, 403, 429].includes(r.status())) {
			restricted = true;
			void p.close().catch(() => {});
		}
	});
	const check = async () => {
		if (
			restricted ||
			(await p
				.getByText(
					/アクセス制限|不正なアクセス|アクセスが集中|ロボットでは|画像認証|しばらく時間を/,
				)
				.count()) ||
			(await p.locator('iframe[src*="captcha"]').count())
		) {
			restricted = true;
			throw Error();
		}
	};
	await p.goto(site + "/sta/web/OnetimeTop.do");
	await check();
	await p
		.getByRole("button", {
			name: "会員登録せずに特急券を購入する",
			exact: true,
		})
		.click();
	await check();
	await p.getByText("利用規約", { exact: true }).first().waitFor();
	await p.getByRole("button", { name: "同意する", exact: true }).click();
	await check();
	stage = "calendar";
	await p.waitForLoadState("load");
	await p.locator("#calDepYmd.hasDatepicker").waitFor();
	const d = p.locator("#calDepYmd");
	const expected = date.replaceAll("-", "/");
	if ((await d.inputValue()) !== expected) {
		const [year, month, dd] = date.split("-").map(Number);
		await p.locator(".btn-item-calender").click();
		const cell = p
			.locator(
				'.ui-datepicker-calendar td[data-year="' +
					year +
					'"][data-month="' +
					(month - 1) +
					'"]',
			)
			.getByText(String(dd), { exact: true });
		await p.locator(".ui-datepicker-calendar").first().waitFor();
		if (!(await cell.count())) await p.locator(".ui-datepicker-next").click();
		await cell.click();
	}
	const choose = (n, label) =>
		p.locator('select[name="' + n + '"]').selectOption({ label });
	stage = "stations";
	await p.waitForLoadState("load");
	await choose("depRoute", "南海線・空港線");
	await p
		.locator("select[name=depSta] option")
		.nth(1)
		.waitFor({ state: "attached" });
	await choose("depSta", up ? "和歌山市" : "難波");
	await choose("arrSta", up ? "難波" : "和歌山市");
	await choose("depHh", hh);
	await choose("depMm", mm);
	if ((await d.inputValue()) !== expected) throw Error("date");
	await check();
	stage = "search";
	await p.getByRole("button", { name: "検索", exact: true }).click();
	await check();
	const selected = async () =>
		(await p.locator("select[name=trainCode] option:checked").textContent())
			.normalize("NFKC")
			.replace(/\s+/g, "");
	const match = "サザン" + number + "号" + hh + ":" + mm + "発";
	if ((await selected()) !== match) throw Error("train");
	stage = "layout";
	await p.locator('input[name=EactionSeatDisplay][value="座席選択"]').click();
	await p.locator("table.seats-table").first().waitFor({ state: "attached" });
	await check();
	if ((await selected()) !== match) throw Error("changed");
	const tables = p.locator("table.seats-table");
	if ((await tables.count()) !== 4) throw Error("cars");
	const total = await p
		.locator("#seats0 table.seats-table")
		.evaluate((table) => {
			const labels = [...table.querySelectorAll("td")]
				.map((n) => n.textContent.trim())
				.filter((t) => /^\d+$/.test(t))
				.map(Number)
				.sort((a, b) => a - b);
			return labels.every((n, i) => n === i + 1) ? labels.length : 0;
		});
	if (![50, 64].includes(total)) throw Error("capacity");
	console.log(total);
} catch (e) {
	console.error(stage);
	process.exitCode = restricted ? 43 : e.name === "TimeoutError" ? 42 : 41;
} finally {
	await browser.close();
}
