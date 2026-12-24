const form = document.querySelector("#apply");
const box = document.querySelector("#message");

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const res = await fetch("/api/apply", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.fromEntries(new FormData(form))),
  });
  box.hidden = false;
  box.textContent = res.ok ? "Thanks, your application is in. The team will get in touch." : "Something went wrong. Please try again.";
  if (res.ok) form.reset();
});
