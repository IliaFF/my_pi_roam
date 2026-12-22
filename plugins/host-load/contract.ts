import { arr, int, lit, method, nul, num, obj, oneOf, Server, SessionId, type Static, union } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { hostLoad } from "./plugin.ts";
const Metric = union([num(), nul()]);
const Capacity = union([obj({ used: num(), total: num() }), nul()]);
const Reading = obj({
  kind: lit("sample"), at: int(), system: oneOf("Linux", "Darwin", "Windows"), cores: Metric, cpu: Metric,
  ram: Capacity, disk: Capacity, load: arr(num()), gpus: arr(obj({ index: int(), cpu: Metric, memory: Capacity })),
});
export type Reading = Static<typeof Reading>;
const Result = union([Reading, obj({ kind: oneOf("offline", "unsupported", "error") })]);
export type Result = Static<typeof Result>;
export const Monitor = hostLoad.remote("monitor", {
  version: 1, params: { session: SessionId }, hostAddress: () => Server(), admission: obj({}),
  methods: { sample: method(obj({ machine: MachineId }), Result) },
});
