import { plugin } from "@earendil-works/pi-roam/v1";
export const jobs = plugin("local.computejobs");
export const messages = jobs.messages({
  en: { title: "Compute Jobs", open: "Open Compute Jobs", denied: "You need access to this session." },
  ru: { title: "Вычисления", open: "Compute Jobs: открыть вычисления", denied: "Нужен доступ к сессии." },
});
