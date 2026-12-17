const tabs = ["Home", "Jobs", "Add", "Calendar", "More"];
function practiceAgenda(today, jobs) {
  return [0, 1, 2].map((offset) => {
    const date = new Date(today);
    date.setDate(date.getDate() + offset);
    return {
      weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()],
      date: date.getDate(),
      jobs: offset === 0 ? jobs.slice(0, 2) : offset === 1 ? jobs.slice(2) : [],
    };
  });
}
function destination(tab, target) {
  if (target === "Add") return { tab, quick: true };
  if (target === "back") return { tab: "Home", quick: false };
  return { tab: tabs.includes(target) ? target : tab, quick: false };
}
module.exports = { tabs, practiceAgenda, destination };
