import type { Reading, Result } from "./contract.ts";

// Fixed commands only. Neither paths nor machine names from the page enter a shell.
export const POSIX = String.raw`
export LC_ALL=C PATH=/usr/bin:/bin:/usr/sbin:/sbin
os=$(uname -s)
echo "os $os"
case "$os" in
Linux)
  ticks() { awk 'NR==1 {sum=0; for(i=2;i<=9;i++)sum+=$i; printf "ticks %.0f %.0f\n",sum,$5+$6;exit}' /proc/stat; }
  ticks
  awk '/^cpu[0-9]+ /{n++} END{print "cores",n}' /proc/stat
  awk '{print "load",$1,$2,$3}' /proc/loadavg
  awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2;ok=1} END{if(ok) printf "ram %.0f %.0f\n",(t-a)*1024,t*1024}' /proc/meminfo
  sleep 0.35
  ticks
  ;;
Darwin)
  echo "cores $(sysctl -n hw.logicalcpu)"
  sysctl -n vm.loadavg | awk '{print "load",$2,$3,$4}'
  top -l 2 -s 1 -n 0 | awk '/CPU usage:/{idle=$7} END{if(idle~/[%]/)print "cpu",100-idle}'
  vm_stat | awk -v t="$(sysctl -n hw.memsize)" 'NR==1{p=$8} /Pages free:|Pages inactive:|Pages speculative:/{a+=$NF} END{if(p>0)printf "ram %.0f %.0f\n",t-a*p,t}'
  ;;
*) exit 0;;
esac
df -Pk / | awk 'END{if(NF>=6)printf "disk %.0f %.0f\n",$3*1024,$2*1024}'
if [ -x /usr/bin/nvidia-smi ]; then
  /usr/bin/nvidia-smi --query-gpu=index,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits | awk -F ', *' 'NR<=32 {print "gpu",$1,$2,$3,$4}'
fi
exit 0`;
export const WINDOWS = String.raw`
$ErrorActionPreference='Stop'; 'os Windows';
$p=Get-CimInstance Win32_ComputerSystem; "cores $($p.NumberOfLogicalProcessors)";
$c=Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'"; "cpu $($c.PercentProcessorTime)";
$m=Get-CimInstance Win32_OperatingSystem; "ram $(($m.TotalVisibleMemorySize-$m.FreePhysicalMemory)*1024) $($m.TotalVisibleMemorySize*1024)";
$d=Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'"; "disk $($d.Size-$d.FreeSpace) $($d.Size)"`;

function number(v: string | undefined) {
  if (!v || !/^\d+(?:\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  return n <= Number.MAX_SAFE_INTEGER ? n : null;
}
function capacity(row: string[], scale = 1) {
  const used = number(row[0]), total = number(row[1]);
  return used !== null && total && used <= total ? { used: used * scale, total: total * scale } : null;
}
function pct(n: number | null) { return n !== null && n >= 0 && n <= 100 ? Math.round(n) : null; }

export function parse(text: string, at = Date.now()): Result {
  const rows = text.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/));
  const get = (name: string) => rows.find(row => row[0] === name)?.slice(1) ?? [];
  const system = get("os")[0];
  if (system !== "Linux" && system !== "Darwin" && system !== "Windows") return { kind: system ? "unsupported" : "error" };
  const ticks = rows.filter(row => row[0] === "ticks");
  let cpu = pct(number(get("cpu")[0]));
  if (ticks.length === 2) {
    const [a,b] = ticks;
    const t0 = number(a?.[1]), t1 = number(b?.[1]), i0 = number(a?.[2]), i1 = number(b?.[2]);
    if (t0 !== null && t1 !== null && i0 !== null && i1 !== null && t1 > t0) cpu = pct(100 * (1 - (i1 - i0) / (t1 - t0)));
  }
  const ram = capacity(get("ram")), disk = capacity(get("disk"));
  if (!ram && !disk && cpu === null) return { kind: "error" };
  const gpus: Reading["gpus"] = [];
  for (const row of rows.filter(row => row[0] === "gpu").slice(0,32)) {
    const index = number(row[1]);
    if (index !== null && Number.isInteger(index)) gpus.push({ index, cpu: pct(number(row[2])), memory: capacity(row.slice(3), 1048576) });
  }
  const load = get("load").slice(0,3).map(number).filter((n): n is number => n !== null);
  return { kind: "sample", at, system, cpu, cores: number(get("cores")[0]), ram, disk, gpus, load: load.length === 3 ? load : [] };
}
