const endpoint =
	"https://api.github.com/repos/duck-ahiru-Z/southern-checker/actions/workflows/check.yml/dispatches";
const slots = new Set(["01:30", "04:10", "08:20", "12:20", "17:20", "21:20"]);

export async function dispatch(time, env, send = fetch, now = Date.now()) {
	const slot = new Date(time + 9 * 3600000).toISOString().slice(11, 16);
	if (!slots.has(slot) || env.PAUSED === "true") return "skip";
	if (now - time >= 10 * 60000) throw Error("Late cron event");
	if (!env.GITHUB_TOKEN) throw Error("Missing GitHub credential");
	const response = await send(endpoint, {
		method: "POST",
		redirect: "manual",
		headers: {
			Accept: "application/vnd.github+json",
			Authorization: "Bearer " + env.GITHUB_TOKEN.trim(),
			"User-Agent": "southern-checker-clock",
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ ref: "main", inputs: { slot } }),
	});
	if (!response.ok) throw Error("GitHub dispatch HTTP " + response.status);
	return slot;
}

export default {
	async scheduled(event, env) {
		event.noRetry();
		await dispatch(event.scheduledTime, env);
	},
};
