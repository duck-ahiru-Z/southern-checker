import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import worker, { dispatch } from "./clock.mjs";

test("one cron emits exactly six main dispatches per JST day", async () => {
	const config = JSON.parse(
		readFileSync(new URL("wrangler.jsonc", import.meta.url)),
	);
	assert.equal(config.workers_dev, false);
	assert.equal(config.preview_urls, false);
	assert.equal(config.triggers.crons.length, 1);
	const [minutes, hours] = config.triggers.crons[0].split(" ");
	const sent = [];
	let ticks = 0;
	for (const hour of hours.split(",")) {
		for (const minute of minutes.split(",")) {
			const time = Date.UTC(2027, 0, 1, +hour, +minute);
			ticks++;
			await dispatch(
				time,
				{ GITHUB_TOKEN: "fixture" },
				async (url, options) => {
					assert.equal(options.redirect, "manual");
					assert.equal(options.headers.Authorization, "Bearer fixture");
					assert.equal(
						url,
						"https://api.github.com/repos/duck-ahiru-Z/southern-checker/actions/workflows/check.yml/dispatches",
					);
					const body = JSON.parse(options.body);
					assert.equal(body.ref, "main");
					sent.push(body.inputs.slot);
					return { ok: true };
				},
				time,
			);
		}
	}
	assert.equal(ticks, 18);
	assert.deepEqual(sent, [
		"12:20",
		"17:20",
		"21:20",
		"01:30",
		"04:10",
		"08:20",
	]);
	assert.equal(worker.fetch, undefined);
});

test("expired, paused and missing credentials never send, rejected posts never retry", async () => {
	const time = Date.UTC(2027, 0, 1, 19, 10);
	let calls = 0;
	const send = async () => {
		calls++;
		return { ok: false, status: 403 };
	};
	const env = { GITHUB_TOKEN: "fixture" };
	await assert.rejects(dispatch(time, env, send, time + 600000), /Late/);
	await assert.rejects(dispatch(time, {}, send, time), /Missing/);
	await dispatch(time, { ...env, PAUSED: "true" }, send, time);
	assert.equal(calls, 0);
	await assert.rejects(dispatch(time, env, send, time), /HTTP 403/);
	assert.equal(calls, 1);
});

test("never follow redirects with a GitHub credential", async () => {
	const time = Date.UTC(2027, 0, 1, 3, 20);
	await assert.rejects(
		dispatch(
			time,
			{ GITHUB_TOKEN: " fixture " },
			async (url, options) => {
				assert.equal(options.redirect, "manual");
				assert.equal(options.headers.Authorization, "Bearer fixture");
				return { ok: false, status: 307 };
			},
			time,
		),
		/HTTP 307/,
	);
});
