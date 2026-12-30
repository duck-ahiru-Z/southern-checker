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
