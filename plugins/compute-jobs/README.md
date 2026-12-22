# Compute Jobs

Open **Compute Jobs** in the session side panel or command palette. Start a non-interactive shell command on a machine you can use. Choose an absolute working directory, or leave it blank for the remote home. POSIX runs `/bin/sh -c`; use `bash script.sh` for Bash scripts. Windows uses PowerShell. Use absolute environment paths if your runtime normally depends on interactive startup scripts.

Jobs belong to the person and session that launched them. Closing the pane or browser does not stop jobs. The server attaches to kept pi-env terminals and attempts to reconnect every 15 seconds. If the machine or daemon loses the terminal, exit status becomes unknown; commands are never resubmitted automatically. Stopping closes the kept terminal, not separately detached processes. The log shows up to the last 16,384 characters; redirect important results to files on the machine. The command, working directory and final output are recorded in the Pi server store. Do not enter credentials. Remove finished jobs to clear history. Limits per person per session: 8 active jobs and 50 total entries.

Agent follow-up is opt-in. It sends a job ID, status, exit code and duration to the main conversation, never shell output, and may trigger billable model work. Stop does not notify. Machines require Use; completion notifications also require Send.
