# Community Q&A Platform — Linux Troubleshooting (Docker Linux Shell)

A reproducible Linux troubleshooting exercise for the **Community Q&A platform**, executed inside a Debian Linux container (`node:20-bookworm-slim` with `iproute2`, `procps`, and `curl`) on macOS.

## How to Run

```bash
cd "Day 9 - Community-QA-Linux-Troubleshooting"
docker build -t day9-qa-linux .
docker run --rm day9-qa-linux
```

To open an interactive Linux bash shell inside the container:

```bash
docker run --rm -it day9-qa-linux bash
```

## 5 Linux Commands Used

| # | Area | Command | What It Checks |
|---|---|---|---|
| 1 | **Logs** | `tail -n 10 /var/log/community-qa/service.log` | Reveals `EADDRINUSE: address already in use 0.0.0.0:3000` when starting the Community Q&A service. |
| 2 | **Ports** | `ss -tulpn` | Identifies the exact TCP listener on `*:3000` and its owning PID. |
| 3 | **Processes** | `ps aux` | Shows the running `node` background process holding port `3000` alongside user (`qauser`) and command args. |
| 4 | **Disk** | `df -h / /var/log/community-qa` | Verifies the root and log filesystems have free space so log writes and restarts won't fail due to `ENOSPC`. |
| 5 | **Permissions** | `ls -la /app/src /var/log/community-qa` | Confirms `qauser` owns `/var/log/community-qa` (`drwxr-xr-x`) and has execute/read permissions on `/app/src/qa-service.js`. |

## Simulated Failure & Resolution

1. A stale background `node` listener occupies port `3000`.
2. Starting `/app/src/qa-service.js` fails immediately with `EADDRINUSE` logged to `/var/log/community-qa/service.log`.
3. After inspecting logs, `ss -tulpn`, `ps aux`, `df -h`, and `ls -la`, the stale PID is terminated (`kill <STALE_PID>`).
4. Restarting `/app/src/qa-service.js` binds `0.0.0.0:3000` cleanly, verified via `ss -tulpn`, `GET /health`, and `GET /api/questions`.

Full captured Linux output is saved in [`TROUBLESHOOTING_OUTPUT.txt`](./TROUBLESHOOTING_OUTPUT.txt).

## Trade-off Note

- **Terminating the conflicting process vs. changing the service port:** Killing the stale process on port `3000` restores the Community Q&A service on its expected port without breaking reverse-proxy/health-check configs, at the risk of interrupting whatever was using port `3000` (so verifying ownership via `ps aux` and `ss -tulpn` first is essential). Moving the Q&A service to another port avoids touching the existing process but requires updating upstream routing.
- **Docker Linux container vs. full Linux VM on macOS:** A container gives authentic Linux `ss`, `ps`, `/proc`, `df`, and `ls -la` tooling in seconds without VM overhead, at the trade-off of not running `systemd` (`systemctl`/`journalctl`), so service logs are written to `/var/log/community-qa/service.log` instead.
