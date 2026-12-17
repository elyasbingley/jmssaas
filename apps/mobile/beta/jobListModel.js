const { contact } = require("./store");
const { practiceAgenda, destination } = require("./routes");
const categories = {
  B01: "Roof leaks",
  B02: "Roof repairs",
  B03: "Inspections",
};
const initial = {
  query: "",
  category: "All categories",
  stage: "All stages",
  sort: "Scheduled",
};
const sorts = ["Scheduled", "Job number", "Category", "Stage"];
function jobRoute(state, target) {
  if (target === "detail") return { tab: "Jobs", detail: true, quick: false };
  if (target === "dismiss") return { ...state, quick: false };
  if (target === "Add") return { ...state, quick: true };
  if (target === "back" && state.quick) return { ...state, quick: false };
  if (target === "back" && state.detail) target = "Jobs";
  return { ...destination(state.tab, target), detail: false };
}
function listRows(jobs, done, filters) {
  const query = filters.query.trim().toLowerCase();
  const phone = /^[+\d() -]+$/.test(query)
    ? query.replace(/\D/g, "").replace(/^61/, "0")
    : "";
  const schedule = practiceAgenda(new Date(), jobs);
  const rows = schedule.flatMap((day, d) =>
    day.jobs.map((job, i) => {
      const { title, phone: mobile, address } = contact(job);
      const stage = done.includes(job.id) ? "Completed" : job.stage;
      const category = categories[job.id];
      const keywords = [
        job.id,
        title,
        job.client,
        address,
        job.summary,
        category,
        stage,
        mobile,
      ]
        .join(" ")
        .toLowerCase();
      const match =
        (phone && mobile.replace(/\D/g, "").includes(phone)) ||
        query.split(/\s+/).every((word) => keywords.includes(word));
      return {
        job,
        title,
        category,
        stage,
        match,
        visit:
          (d ? "Tomorrow" : "Today") +
          " · " +
          ["8:00 am", "11:00 am", "2:00 pm"][i],
      };
    }),
  );
  const visible = rows.filter(
    (r) =>
      r.match &&
      (filters.category === initial.category ||
        r.category === filters.category) &&
      (filters.stage === initial.stage || r.stage === filters.stage),
  );
  if (filters.sort === "Job number")
    visible.sort((a, b) => b.job.id.localeCompare(a.job.id));
  if (filters.sort === "Category" || filters.sort === "Stage") {
    const key = filters.sort.toLowerCase();
    visible.sort((a, b) => a[key].localeCompare(b[key]));
  }
  return visible;
}
module.exports = { initial, sorts, jobRoute, listRows, categories };
