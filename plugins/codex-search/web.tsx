import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SearchIcon, thingPage, useMakeState, type MakeProps } from "@earendil-works/pi-roam/v1/web";
import { messages, SearchKind } from "./plugin.ts";

function SearchMake({ onState }: MakeProps<Record<string, never>>) {
	useMakeState(onState, () => ({ kind: "ready", input: {} }), []);
	return null;
}

export default defineFacet((_host, self) => {
	thingPage(self, SearchKind, {
		title: messages.message("title"),
		icon: SearchIcon,
		views: [],
		configuration: true,
		make: { component: SearchMake },
	});
	self.contribute(Translations, messages.translations);
});
