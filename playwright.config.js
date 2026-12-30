export default {
	testMatch: "**/web.spec.js",
	webServer: {
		reuseExistingServer: true,
		command:
			"node node_modules/vite/bin/vite.js preview --bypass-lock --host 127.0.0.1 --base=/southern-checker/ --port 4193",
		url: "http://127.0.0.1:4193/southern-checker/",
	},
	use: {
		baseURL: "http://127.0.0.1:4193/southern-checker/",
		timezoneId: "America/New_York",
	},
};
