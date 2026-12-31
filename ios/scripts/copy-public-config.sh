#!/bin/bash
# Keep an optional, local project configuration out of the bundle apart from these two public fields.
set -euo pipefail
config="${KINOTIX_IOS_ACCOUNT_CONFIG:-$SRCROOT/../app/supabase.json}"
destination="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/Supabase.json"
if [[ ! -f "$config" ]]; then
    /bin/rm -f "$destination"
    exit 0
fi
url="$(/usr/bin/plutil -extract url raw -o - "$config" 2>/dev/null || true)"
key="$(/usr/bin/plutil -extract publishableKey raw -o - "$config" 2>/dev/null || true)"
if [[ ! "$url" =~ ^https://[a-z0-9-]+\.supabase\.co/?$ || ! "$key" =~ ^sb_publishable_[a-zA-Z0-9_-]+$ ]]; then
    /bin/rm -f "$destination"
    echo "warning: Ungültige öffentliche Kontokonfiguration. Es wird nur der Gastmodus eingerichtet."
    exit 0
fi
/bin/mkdir -p "$(/usr/bin/dirname "$destination")"
printf '{"url":"%s","publishableKey":"%s"}\n' "$url" "$key" > "$destination"
/bin/chmod 644 "$destination"
