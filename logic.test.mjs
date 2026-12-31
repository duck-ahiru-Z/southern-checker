import test from "node:test";
import assert from "node:assert/strict";
import {
	trips,
	next,
	day,
	minute,
	time,
	calendar,
	checked,
	classify,
	offset,
} from "./src/logic.ts";
import data from "./data.json" with { type: "json" };
const now = Date.parse(checked);
(await import("./src/logic.ts")).install({ ...data, records: {} });
for (const kind of ["weekday", "holiday"])
	test(kind + " 全区間", () => {
		const d = Object.keys(calendar).find((k) => calendar[k] === kind);
		for (let a = 0; a <= 10; a++)
			for (let b = 0; b <= 10; b++) {
				const rows = trips(d, a, b, now);
				if (a === b) {
					assert.equal(rows.length, 0);
					continue;
				}
				const expected = data.table[a > b ? "up" : "down"][kind].filter(
					(r) => Math.max(a, b) !== 10 || r.times[a > b ? 0 : 11] != null,
				);
				assert.deepEqual(
					rows.map((r) => r.num).sort((x, y) => x - y),
					expected.map((r) => r.number),
				);
				for (const t of rows) {
					assert(t.dep < t.arr);
					assert.equal(
						t.model,
						expected.find((x) => x.number === t.num).p ? 12000 : 0,
					);
				}
				if (kind === "weekday") assert(!next(rows, 0).premium);
				else if (rows.some((t) => t.model))
					assert(!next(rows, rows.find((t) => t.model).dep).near);
				assert(!next(rows, 1500).near);
			}
	});
test("JST", () => {
	const midnight = Date.parse("2026-12-31T15:00Z");
	assert.equal(day(midnight), "2027-01-01");
	assert.equal(offset(day(midnight), -1), "2026-12-31");
	assert.equal(time(minute(midnight, "2026-12-31")), "24:00");
	assert.equal(offset("2028-02-29", 1), "2028-03-01");
	assert(trips(Object.keys(calendar)[0], 7, 9, now).some((x) => x.dep > 1440));
});
test("conflict and expiry", () => {
	const r = { source: "seat", checked, model: 10000 };
	assert.equal(classify(true, [r], now).source, "conflict");
	assert.equal(classify(false, [r], now + 86400000).source, "unknown");
	assert.equal(classify(false, [r], now).model, 10000);
	assert.deepEqual(trips(day(now), 0, 9, now + 15 * 86400000), []);
});
test("statistics do not mix estimates and actuals", async () => {
	const { summary } = await import("./src/logic.ts");
	const input = {
		[day(now) + "/2"]: [{ source: "seat", model: 12000, checked }],
		[day(now) + "/4"]: [{ source: "actual", model: 10000, checked }],
	};
	const g = summary(input, now);
	assert.deepEqual(g["実車確認"]["全体"], { count: 1, p: 0, total: 68 });
	assert.equal(g["情報源別（推定を含む）"]["座席表から推定"].p, 1);
});
test("later seat replaces previous phase, broken update rejected", async () => {
	const { install, records } = await import("./src/logic.ts");
	const first = {
		source: "seat",
		checked: new Date(now - 300000).toISOString(),
		model: 12000,
	};
	const last = { source: "seat", checked, model: 10000 };
	assert.equal(classify(false, [first, last], now).model, 10000);
	assert.equal(classify(true, [first, last], now).source, "conflict");
	assert.throws(() => install({ ...data, records: { broken: [null] } }));
	assert.equal((await import("./src/logic.ts")).records, records);
});
test("accept seat observations and keep them after invalid source", async () => {
	const logic = await import("./src/logic.ts");
	const key = day(now) + "/29";
	const seat = { checked, source: "seat", model: 10000 };
	logic.install({ ...data, records: { [key]: [seat] } });
	assert.throws(() =>
		logic.install({
			...data,
			records: { [key]: [{ ...seat, source: "broken" }] },
		}),
	);
	assert.deepEqual(logic.records[key], [seat]);
	logic.install({ ...data, records: {} });
});
