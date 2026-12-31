import { test, expect } from "@playwright/test";
import data from "./data.json" with { type: "json" };
const date = Object.keys(data.calendar).find(
	(d) => d >= data.checked.slice(0, 10) && data.calendar[d] === "holiday",
);
test.beforeEach(async ({ page }) => {
	await page.clock.setFixedTime(new Date(date + "T09:15:00+09:00"));
	await page.goto("./");
	await page.waitForSelector(".hero", { timeout: 4000 });
});
test("screens", async ({ page }) => {
	await page.evaluate(() => document.fonts.ready);
	for (const width of [402, 1440, 320, 360, 390, 430, 768, 1024]) {
		await page.setViewportSize({ width, height: 940 });
		await page.waitForFunction(
			() =>
				document.querySelector(".marker").getBoundingClientRect().top -
					document.querySelector(".scroll").getBoundingClientRect().top ===
				document.querySelector("button.row").offsetHeight,
		);
		await page.screenshot({
			fullPage: true,
			path: "screens/" + width + ".png",
		});
		expect
			.soft(
				await page.evaluate(() => document.documentElement.scrollWidth),
				String(width),
			)
			.toBe(width);
	}
});
test("controls", async ({ page }) => {
	const click = (name) =>
		page
			.getByRole("button", { name, exact: true })
			.first()
			.click({ timeout: 2500 });
	await click("お気に入り");
	await click("駅を入れ替え");
	await page.reload();
	await expect(page.locator(".station").first()).toContainText("なんば");
	await click("メニュー");
	await click("お気に入り区間");
	await click("削除");
	await page.reload();
	await click("メニュー");
	await click("お気に入り区間");
	await expect(page.locator("article")).toContainText("ありません");
	await click("発車案内に戻る");
	await click("翌日");
	await click("前日");
	await page.locator(".station").first().click();
	await expect(page.locator("article button:disabled")).toHaveCount(1);
	await page.locator("article .line").nth(1).click();
	await click("時刻を指定");
	await page.locator("input").fill("12:00");
	await click("指定する 〉");
	await page.locator("button.row").first().click();
	await expect(page.locator("article")).toContainText("判定根拠");
	await expect(page.locator("a.ticket")).toHaveAttribute(
		"href",
		"https://www.club-nankai.jp/",
	);
	await click("発車案内に戻る");
	await click("プレミアムのみ");
	await expect(page.locator("button.row:not(.blue)")).toHaveCount(0);
});
test("all layouts", async ({ page }) => {
	test.setTimeout(180000);
	const click = async (name) =>
		page
			.getByRole("button", { name, exact: true })
			.first()
			.click({ timeout: 3000 });
	const shot = async (name) => {
		for (const width of [
			320, 360, 390, 402, 430, 768, 1024, 1280, 1440, 1920,
		]) {
			await page.setViewportSize({ width, height: 950 });
			await page.evaluate(
				() =>
					new Promise((done) =>
						requestAnimationFrame(() =>
							requestAnimationFrame(() => done(true)),
						),
					),
			);
			await page.screenshot({
				path: "screens/pages/" + name + "-" + width + ".png",
				fullPage: true,
			});
			expect
				.soft(
					await page.evaluate(() => document.documentElement.scrollWidth),
					name + width,
				)
				.toBe(width);
		}
		if (name !== "home") await click("発車案内に戻る");
	};
	await click("お気に入り");
	await shot("home");
	for (const [i, name] of ["from", "to"].entries()) {
		await page.locator(".station").nth(i).click();
		await shot(name);
	}
	await page.locator(".dates button").nth(1).click();
	await shot("date");
	await click("時刻を指定");
	await shot("time");
	await page.locator("button.row").first().click();
	await shot("detail");
	await click("メニュー");
	await shot("menu");
	for (const [i, name] of [
		"お気に入り区間",
		"運行履歴",
		"車両紹介",
		"統計情報",
		"表示設定",
		"サイトについて",
	].entries()) {
		await click("メニュー");
		await click(name);
		if (i === 0) await click("編集");
		await shot(
			["favorites", "history", "cars", "stats", "settings", "about"][i],
		);
	}
});
test("updates without reload, hidden pause and history", async ({ page }) => {
	const { createHash } = await import("node:crypto");
	const updated = structuredClone(data);
	updated.records = {};
	updated.statistics = {
		[date]: {
			attempts: 2,
			success: 2,
			marked: 1,
			matches: 1,
			trains: 1,
			changes: 0,
			pairs: 1,
			estimatedPremium: 1,
		},
	};
	const key = date + "/2";
	const checked = date + "T08:00:00+09:00";
	updated.records[key] = [
		{ source: "seat", model: 12000, checked },
		{ source: "actual", model: 12000, checked },
	];
	const body = JSON.stringify(updated);
	const version = createHash("sha256").update(body).digest("hex");
	let polls = 0,
		gets = 0;
	await page.route("**/status.json", (route) => {
		polls++;
		return route.fulfill({ json: { version } });
	});
	await page.route("**/" + version + ".json", (route) => {
		gets++;
		return route.fulfill({ body, contentType: "application/json" });
	});
	const visibility = (hidden) =>
		page.evaluate((hidden) => {
			Object.defineProperty(document, "hidden", {
				configurable: true,
				value: hidden,
			});
			document.dispatchEvent(new Event("visibilitychange"));
		}, hidden);
	await visibility(true);
	await visibility(false);
	await expect.poll(() => gets).toBe(1);
	await page.getByRole("button", { name: "運行履歴", exact: true }).click();
	await expect(page.locator(".matrix")).toContainText("座席表から推定");
	await visibility(true);
	await visibility(false);
	await expect.poll(() => polls).toBe(2);
	expect(gets).toBe(1);
	for (const name of ["history", "stats"]) {
		if (name === "stats")
			await page
				.locator("article")
				.getByRole("button", { name: "統計情報" })
				.click();
		for (const width of [
			320, 360, 390, 402, 430, 768, 1024, 1280, 1440, 1920,
		]) {
			await page.setViewportSize({ width, height: 940 });
			await page.screenshot({
				path: "screens/" + name + "-fixture-" + width + ".png",
				fullPage: true,
			});
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth),
			).toBe(width);
		}
	}
	await expect(page.locator("meter")).toHaveCount(1);
});
test("five minute poll pauses when hidden", async ({ page }) => {
	await page.clock.install({ time: new Date(date + "T09:15:00+09:00") });
	let count = 0;
	await page.route("**/status.json", (route) => {
		count++;
		return route.continue();
	});
	await page.reload();
	await expect.poll(() => count).toBe(1);
	await page.clock.fastForward(300001);
	await expect.poll(() => count).toBe(2);
	await page.evaluate(() => {
		Object.defineProperty(document, "hidden", { value: true });
		document.dispatchEvent(new Event("visibilitychange"));
	});
	await page.clock.fastForward(300001);
	expect(count).toBe(2);
});

test("delayed station lists and selected train", async ({ browser }) => {
	const { readCapacity } = await import("./seat-page.mjs");
	const ctx = await browser.newContext({ serviceWorkers: "block" });
	try {
		const p = await ctx.newPage();
		const html = `<meta charset=utf-8><img src="/slow.png"><button>会員登録せずに特急券を購入する</button>
<h2>利用規約</h2><button>同意する</button>
<input id=calDepYmd class=hasDatepicker value="2026/12/31">
<select name=depRoute onchange="setTimeout(()=>location.href='/stations',150)"><option></option><option>南海線・空港線</option></select>
<select name=depSta id=a><option></option><option>堺</option><option>難波</option></select><select name=arrSta id=b><option></option><option>和歌山市</option></select>
<select name=depHh><option>14</option></select><select name=depMm><option>50</option></select>
<button onclick="if(location.pathname!=='/stations')throw Error();setTimeout(()=>trains.add(new Option('サザン３１号　14:50発')),250)">検索</button>
<select name=trainCode id=trains></select>
<input type=button name=EactionSeatDisplay value="座席選択" onclick="document.querySelector('section').hidden=false;setTimeout(()=>document.querySelector('section').insertAdjacentHTML('beforeend','<table class=seats-table></table>'),350)">
<section hidden><div id=seats0><table class=seats-table><tr>${Array.from({ length: 64 }, (_, i) => "<td>" + (i + 1) + "</td>").join("")}</tr></table></div>${"<table class=seats-table></table>".repeat(2)}</section>`;
		await ctx.route("**/*", (r) =>
			r.request().resourceType() === "image"
				? undefined
				: r.fulfill({
						contentType: "text/html; charset=utf-8",
						body: r.request().url().endsWith("/stations")
							? html
									.replace("<option>和歌山市</option>", "")
									.replace("<option>難波</option>", "")
									.replace("<option>南海線", "<option selected>南海線") +
								`<script>setTimeout(()=>{a.add(new Option('難波'));b.add(new Option('和歌山市'))},450)</script>`
							: html,
					}),
		);
		expect(
			await readCapacity(p, {
				date: "2026-12-31",
				number: "31",
				up: false,
				hh: "14",
				mm: "50",
			}),
		).toBe(64);
		await p.close();
		await ctx.unroute("**/*");
		const second = html
			.replace("<option>南海線", "<option selected>南海線")
			.replace("if(location.pathname!=='/stations')throw Error();", "")
			.replace("３１号", "３３号");
		await ctx.route("**/*", (r) =>
			r.fulfill({ contentType: "text/html; charset=utf-8", body: second }),
		);
		expect(
			await readCapacity(await ctx.newPage(), {
				date: "2026-12-31",
				number: "33",
				up: false,
				hh: "14",
				mm: "50",
			}),
		).toBe(64);
	} finally {
		await ctx.close();
	}
});
test("restriction stops immediately", async ({ browser }) => {
	const { readCapacity } = await import("./seat-page.mjs");
	const ctx = await browser.newContext({ serviceWorkers: "block" });
	try {
		await ctx.route("**/*", (r) => r.fulfill({ status: 429, body: "limited" }));
		await expect(readCapacity(await ctx.newPage(), {})).rejects.toMatchObject({
			code: 43,
		});
	} finally {
		await ctx.close();
	}
});

test("connection reset is retryable without disclosing request details", async ({
	browser,
}) => {
	const { readCapacity } = await import("./seat-page.mjs");
	const ctx = await browser.newContext({ serviceWorkers: "block" });
	try {
		await ctx.route("**/*", (r) => r.abort("connectionreset"));
		await expect(readCapacity(await ctx.newPage(), {})).rejects.toMatchObject({
			code: 42,
			message: expect.stringMatching(
				/^open network_CONNECTION_RESET [0-9]+ failed 0$/,
			),
		});
	} finally {
		await ctx.close();
	}
});

for (const limited of [false, true]) {
	test(
		"timeout keeps " + (limited ? "restriction stop" : "stage diagnostic"),
		async ({ browser }) => {
			const { readCapacity } = await import("./seat-page.mjs");
			const ctx = await browser.newContext({ serviceWorkers: "block" });
			try {
				const p = await ctx.newPage();
				const base = p.setDefaultTimeout.bind(p);
				p.setDefaultTimeout = () => base(650);
				await ctx.route("**/*", (r) =>
					r.fulfill({
						contentType: "text/html; charset=utf-8",
						body: limited
							? "<div>waiting</div><script>setTimeout(()=>document.body.innerText='アクセス制限',240)</script>"
							: "<div>waiting</div>",
					}),
				);
				await expect(readCapacity(p, {})).rejects.toMatchObject(
					limited
						? { code: 43 }
						: {
								code: 42,
								message: expect.stringMatching(
									/^entry timeout [0-9]+ response 200$/,
								),
							},
				);
			} finally {
				await ctx.close();
			}
		},
	);
}
