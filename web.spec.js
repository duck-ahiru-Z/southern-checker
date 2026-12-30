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
