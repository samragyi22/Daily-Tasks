FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    iproute2 \
    procps \
    curl \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -s /bin/bash qauser \
    && mkdir -p /app/src /var/log/community-qa \
    && chown -R qauser:qauser /app /var/log/community-qa

WORKDIR /app
COPY src/qa-service.js /app/src/qa-service.js
COPY scripts/run-troubleshooting-demo.sh /app/run-troubleshooting-demo.sh
RUN chmod +x /app/run-troubleshooting-demo.sh && chown -R qauser:qauser /app

USER qauser
EXPOSE 3000

CMD ["/app/run-troubleshooting-demo.sh"]
