#!/bin/sh
# Map Home Assistant add-on options to the environment variables the console already reads, then
# start it. Every default the service ships assumes a developer machine on loopback; the add-on
# needs a container default instead, so the three that differ are set here.
set -eu

OPTIONS=/data/options.json

# Print one option value, or nothing when the option is absent (first start, or a run outside HA).
read_option() {
  if [ ! -f "$OPTIONS" ]; then
    return 0
  fi
  node -e '
    const fs = require("node:fs");
    const options = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const value = options[process.argv[2]];
    if (value !== undefined && value !== null) process.stdout.write(String(value));
  ' "$OPTIONS" "$1"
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
