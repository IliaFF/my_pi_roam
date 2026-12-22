# Host Load

Open **Host load** from the session side menu or command palette. While visible, this pane samples machines for which the signed-in person has Use permission. It runs fixed, read-only OS commands through Pi Roam's machine connections, including remote connections. Opening the panel may connect to remote machines. No extra agents or monitoring servers are needed.

CPU usage, recent CPU samples, memory, system disk, POSIX load averages, and Linux NVIDIA GPUs with `/usr/bin/nvidia-smi`. Linux reads host `/proc` rather than container quotas; macOS estimates memory from `vm_stat`. Last 30 CPU samples are local to the pane. No process names or command output are sent to the browser. Refresh defaults to 10 seconds, with a 3-second server cache. Manual mode takes a sample on opening, changing modes, returning to the tab, and refreshing.
