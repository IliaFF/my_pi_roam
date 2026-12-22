import { plugin } from "@earendil-works/pi-roam/v1";
export const hostLoad = plugin("local.hostload");
export const messages = hostLoad.messages({
  en: { title: "Host load", open: "Open host load", denied: "You need access to this session." },
  ru: { title: "Нагрузка хостов", open: "Открыть нагрузку хостов", denied: "Нужен доступ к сессии." },
});
