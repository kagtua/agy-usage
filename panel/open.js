void (async () => {
  const theme = await magpie.ready;
  const url = new URL("http://127.0.0.1:39371/magpie-agy-usage/");
  url.searchParams.set("lang", theme.lang || "en");
  url.searchParams.set("theme", theme.dark ? "dark" : "light");
  location.replace(url.href);
})();
