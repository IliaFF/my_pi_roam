import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { SearchKind } from "./plugin.ts";

export default defineFacet((host) => {
	thingServer(host, SearchKind, { implement: () => ({}) });
});
