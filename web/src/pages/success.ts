export {};

const params = new URLSearchParams(location.search);
if (params.get("hidden") === "1") {
  document.querySelector<HTMLElement>("[data-published]")!.hidden = true;
  document.querySelector<HTMLElement>("[data-hidden]")!.hidden = false;
} else if (params.get("replaced") === "1") {
  document.querySelector<HTMLElement>("[data-replaced]")!.hidden = false;
}
