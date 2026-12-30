import { snapshot, install } from "./logic";
async function digest(text: string) {
	const bytes = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text),
	);
	return Array.from(new Uint8Array(bytes), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
}
export function watch(changed: () => void) {
	if (!import.meta.env.PROD) return;
	let active: AbortController | undefined;
	let version = "";
	async function poll() {
		if (document.hidden) {
			active?.abort();
			active = undefined;
			return;
		}
		if (active) return;
		const current = new AbortController();
		active = current;
		const request = async (path: string) => {
			const r = await fetch(import.meta.env.BASE_URL + path, {
				cache: "no-store",
				signal: AbortSignal.any([current.signal, AbortSignal.timeout(15000)]),
			});
			if (!r.ok) throw Error("update unavailable");
			return r.text();
		};
		try {
			version ||= await digest(JSON.stringify(snapshot));
			const next = JSON.parse(await request("status.json")).version;
			if (next === version || !/^[a-f0-9]{64}$/.test(next)) return;
			const raw = await request(next + ".json");
			if ((await digest(raw)) !== next || current.signal.aborted) return;
			install(JSON.parse(raw));
			version = next;
			changed();
		} catch {
			/* 次回まで検証済みデータを維持 */
		} finally {
			if (active === current) active = undefined;
		}
	}
	const timer = setInterval(poll, 300000);
	document.addEventListener("visibilitychange", poll);
	void poll();
	return () => {
		clearInterval(timer);
		active?.abort();
		document.removeEventListener("visibilitychange", poll);
	};
}
