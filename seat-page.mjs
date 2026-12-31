const site = "https://www.club-nankai.jp";
export async function readCapacity(p, { date, number, hh, mm, up }) {
	let restricted = false;
	let stage = "open";
	let since = Date.now();
	let status = 0;
	let network = "none";
	function enter(step) {
		stage = step;
		since = Date.now();
	}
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
	try {
		p.setDefaultTimeout(25000);
		p.setDefaultNavigationTimeout(35000);
		p.on("requestfailed", (r) => {
			if (r.resourceType() === "document" && new URL(r.url()).origin === site)
				network = "failed";
		});
		await p.route("**/*", (r) => {
			if (restricted || new URL(r.request().url()).origin !== site)
				return r.abort();
			return r.fallback();
		});
		p.on("response", (r) => {
			if (r.request().resourceType() === "document") {
				status = r.status();
				network = "response";
			}
			if ([401, 403, 429].includes(r.status())) {
				restricted = true;
				void p.close().catch(() => {});
			}
		});
		await p.goto(site + "/sta/web/OnetimeTop.do", {
			waitUntil: "domcontentloaded",
		});
		await check();
		enter("entry");
		await p
			.getByRole("button", {
				name: "会員登録せずに特急券を購入する",
				exact: true,
			})
			.click();
		await check();
		enter("terms");
		await p.getByText("利用規約", { exact: true }).first().waitFor();
		enter("consent");
		await p.getByRole("button", { name: "同意する", exact: true }).click();
		await check();
		enter("calendar");
		await p.waitForLoadState("domcontentloaded");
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
			await p.waitForFunction(
				(value) => document.querySelector("#calDepYmd")?.value === value,
				expected,
			);
		}
		const choose = (n, label) =>
			p.locator('select[name="' + n + '"]').selectOption({ label });
		enter("route");
		await p.waitForLoadState("domcontentloaded");
		// The change handler submits the form after selectOption resolves.
		const route = "南海線・空港線";
		const currentRoute = await p
			.locator("select[name=depRoute] option:checked")
			.first()
			.textContent();
		if (
			currentRoute?.trim() !== route ||
			(await p.locator("select[name=depSta] option").count()) <= 1
		) {
			enter("routeReload");
			await Promise.all([
				p.waitForEvent("framenavigated", {
					predicate: (frame) => frame === p.mainFrame(),
					timeout: 35000,
				}),
				choose("depRoute", route),
			]);
			await p.waitForLoadState("domcontentloaded");
			await check();
		}
		enter("routeVerify");
		if (
			(
				await p.locator("select[name=depRoute] option:checked").textContent()
			)?.trim() !== route ||
			(await d.inputValue()) !== expected
		)
			throw Error("route reset");
		enter("originList");
		const origin = up ? "和歌山市" : "難波",
			destination = up ? "難波" : "和歌山市";
		await p
			.locator("select[name=depSta] option")
			.filter({ hasText: origin })
			.first()
			.waitFor({ state: "attached" });
		enter("origin");
		await choose("depSta", origin);
		enter("destination");
		await choose("arrSta", destination);
		enter("time");
		await choose("depHh", hh);
		await choose("depMm", mm);
		enter("verify");
		for (const [name, value] of Object.entries({
			depSta: origin,
			arrSta: destination,
			depHh: hh,
			depMm: mm,
		})) {
			if (
				(
					await p
						.locator("select[name=" + name + "] option:checked")
						.textContent()
				)?.trim() !== value
			)
				throw Error("selection changed");
		}
		if ((await d.inputValue()) !== expected) throw Error("date");
		await check();
		enter("searchReady");
		const search = p.getByRole("button", { name: "検索", exact: true });
		await search.waitFor();
		enter("search");
		await search.click({ noWaitAfter: true });
		enter("results");
		await p
			.locator("select[name=trainCode] option:checked")
			.waitFor({ state: "attached", timeout: 40000 });
		await check();
		enter("train");
		const selected = async () =>
			(await p.locator("select[name=trainCode] option:checked").textContent())
				.normalize("NFKC")
				.replace(/\s+/g, "");
		const match = "サザン" + number + "号" + hh + ":" + mm + "発";
		if ((await selected()) !== match) throw Error("train");
		enter("layout");
		await p.locator('input[name=EactionSeatDisplay][value="座席選択"]').click();
		enter("table");
		await p.locator("table.seats-table").first().waitFor({ state: "attached" });
		await check();
		enter("trainChanged");
		if ((await selected()) !== match) throw Error("changed");
		const tables = p.locator("table.seats-table");
		enter("carCount");
		await tables.nth(3).waitFor({ state: "attached", timeout: 12000 });
		if ((await tables.count()) !== 4) throw Error("cars");
		enter("capacity");
		const total = await p
			.locator("#seats0 table.seats-table")
			.evaluate((table) => {
				const labels = [...table.querySelectorAll("td")]
					.map((n) => n.textContent.normalize("NFKC").trim())
					.filter((t) => /^\d+$/.test(t))
					.map(Number)
					.sort((a, b) => a - b);
				return labels.every((n, i) => n === i + 1) ? labels.length : 0;
			});
		if (![50, 64].includes(total)) throw Error("capacity");
		await check();
		enter("trainChanged");
		if ((await selected()) !== match) throw Error("changed");
		return total;
	} catch (e) {
		if (e.name === "TimeoutError" && !p.isClosed())
			await check().catch(() => {});
		const transport =
			network === "failed" &&
			/net::ERR_(?:CONNECTION_(?:RESET|CLOSED|TIMED_OUT|REFUSED)|TIMED_OUT|NAME_NOT_RESOLVED|NETWORK_CHANGED|EMPTY_RESPONSE)\b/.exec(
				e.message,
			);
		const code = restricted
			? 43
			: e.name === "TimeoutError" || transport
				? 42
				: 41;
		const detail = [
			stage,
			transport
				? "network_" + transport[0].slice(9)
				: code === 42
					? "timeout"
					: "invalid",
			Date.now() - since,
			network,
			status,
		].join(" ");
		throw Object.assign(new Error(detail), { code });
	}
}
