#!/bin/sh
# Map Home Assistant add-on options to the environment variables the console already reads, then
# start it. Every default the service ships assumes a developer machine on loopback; the add-on
# needs a container default instead, so the three that differ are set here.
set -eu

OPTIONS=${OPTIONS:-/data/options.json}

# A corrupt options file used to kill the script with a Node stack trace, and the Supervisor
# restarted it into the same failure forever. Report it once and fall back to the service defaults.
OPTIONS_USABLE=0
if [ -f "$OPTIONS" ]; then
  if node -e '
    const fs = require("node:fs");
    const options = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    if (options === null || typeof options !== "object" || Array.isArray(options)) process.exit(1);
  ' "$OPTIONS" 2>/dev/null; then
    OPTIONS_USABLE=1
  else
    echo "run.sh: $OPTIONS is unreadable or not a JSON object; starting with the service defaults" >&2
  fi
fi

# Print one option value, or nothing when the option is absent (first start, or a run outside HA).
read_option() {
  if [ "$OPTIONS_USABLE" != 1 ]; then
    return 0
  fi
  node -e '
    const fs = require("node:fs");
    const options = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const value = options[process.argv[2]];
    if (value !== undefined && value !== null) process.stdout.write(String(value));
  ' "$OPTIONS" "$1" || true
}

export Z2M_GUI_BIND=0.0.0.0
export Z2M_GUI_PORT=8099
export Z2M_GUI_CONFIG_DIR=/data

# Only override when the option carries a value; the service keeps its own default otherwise.
for mapping in \
  "mqtt_url:Z2M_GUI_MQTT_URL" \
  "mqtt_base_topic:Z2M_GUI_MQTT_BASE_TOPIC" \
  "mqtt_username:Z2M_GUI_MQTT_USERNAME" \
  "mqtt_password:Z2M_GUI_MQTT_PASSWORD"
do
  option=${mapping%%:*}
  variable=${mapping#*:}
  value=$(read_option "$option")
  if [ -n "$value" ]; then
    export "$variable=$value"
  fi
done

exec node /app/server/index.js
