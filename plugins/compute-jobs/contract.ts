import { arr, bool, int, method, nul, obj, oneOf, Server, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { jobs } from "./plugin.ts";
export const Spec = obj({ machine: MachineId, name: str({max:80}), command: str({min:1,max:16000}), folder: str({max:4096}), notify: bool() });
export type Spec = Static<typeof Spec>;
const Id = str({min:1,max:64});
export const Job = obj({ id: Id, spec: Spec, started: int(), ended: int(), status: oneOf("starting","running","reconnecting","completed","failed","stopped","lost"),
  code: union([int(),nul()]), notification: oneOf("off","armed","pending","sent","failed"), truncated: bool(), log: str() });
export type Job = Static<typeof Job>;
export const Jobs = jobs.remote("jobs", {
  version: 1, params: { session:SessionId }, hostAddress:()=>Server(), admission: obj({}),
  methods: {
    list: method(obj({}),arr(Job)), start: method(Spec,Id), stop: method(obj({id:Id})), forget: method(obj({id:Id})),
  },
});
