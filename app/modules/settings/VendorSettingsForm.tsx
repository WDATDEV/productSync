import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import type { ConnectionTestResult, SettingFieldView, VendorSettingsView } from "../../shared/settings";
import { VENDOR_LABELS } from "../../shared/vendors";
import { formatDateTime } from "../shared/format";

const SOURCE_LABEL = { dashboard: "Saved in dashboard", env: "From .env", default: "Default" } as const;

const inputValue = (e: Event) => (e.currentTarget as HTMLInputElement).value;

function sourceText(field: SettingFieldView) {
  if (!field.source) return "Not set";
  const base = SOURCE_LABEL[field.source];
  return field.source === "dashboard" && field.updatedAt
    ? `${base} ${formatDateTime(field.updatedAt)}${field.updatedBy ? ` by ${field.updatedBy}` : ""}`
    : base;
}

/**
 * Secret fields start empty and are write-only: typing a value replaces the
 * stored secret, leaving the field blank keeps it. The stored value is never
 * sent to the browser, so it can't be displayed here.
 */
export function VendorSettingsForm({ initial }: { initial: VendorSettingsView }) {
  const save = useFetcher<{ settings?: VendorSettingsView; saved?: boolean; error?: string }>();
  const test = useFetcher<{ test?: ConnectionTestResult; error?: string }>();
  const view = save.data?.settings ?? initial;
  const vendor = view.vendor;

  const blank = () => Object.fromEntries(view.fields.map((f) => [f.key, f.secret ? "" : (f.source === "dashboard" ? f.value ?? "" : "")]));
  const [values, setValues] = useState<Record<string, string>>(blank);
  // After a successful save, clear the typed secrets so they don't linger in memory/state.
  useEffect(() => {
    if (save.data?.saved) setValues(blank());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save.data]);

  const submit = (clear: string[] = []) =>
    save.submit({ values, clear } as never, {
      method: "post",
      action: `/app/api/vendors/${vendor}/settings`,
      encType: "application/json",
    });

  return (
    <s-section heading={`${VENDOR_LABELS[vendor]} connection`}>
      <s-stack direction="block" gap="base">
        {!view.encryptionReady && (
          <s-banner tone="warning" heading="Secrets can't be saved yet">
            SETTINGS_ENCRYPTION_KEY is missing from the server&apos;s .env file.
          </s-banner>
        )}

        {view.fields.map((field) => {
          const common = {
            label: field.label,
            name: field.key,
            value: values[field.key] ?? "",
            details: `${sourceText(field)}${field.help ? ` — ${field.help}` : ""}`,
            onInput: (e: Event) => {
              // Read now: currentTarget is null by the time React runs the state updater.
              const next = inputValue(e);
              setValues((v) => ({ ...v, [field.key]: next }));
            },
          };
          if (field.secret) {
            return (
              <s-stack key={field.key} direction="inline" gap="small-200" alignItems="end">
                <s-password-field
                  {...common}
                  autocomplete="off"
                  placeholder={field.isSet ? "Saved — leave blank to keep the current value" : "Not set"}
                />
                {field.source === "dashboard" && (
                  <s-button variant="tertiary" tone="critical" onClick={() => submit([field.key])}>
                    Remove
                  </s-button>
                )}
              </s-stack>
            );
          }
          // Non-secret: show the effective value (from .env/default) as the placeholder.
          const placeholder = field.source && field.source !== "dashboard" ? field.value ?? "" : field.placeholder ?? "";
          return field.type === "number" ? (
            <s-number-field key={field.key} {...common} placeholder={placeholder} min={1} max={65535} />
          ) : (
            <s-text-field key={field.key} {...common} placeholder={placeholder} />
          );
        })}

        {save.data?.error && <s-banner tone="critical">{save.data.error}</s-banner>}
        {save.data?.saved && save.state === "idle" && <s-banner tone="success">Settings saved.</s-banner>}

        {test.data?.test && (
          <s-banner tone={test.data.test.ok ? "success" : "critical"} heading={test.data.test.message}>
            {test.data.test.details.length > 0 && (
              <s-unordered-list>
                {test.data.test.details.map((d) => (
                  <s-list-item key={d}>{d}</s-list-item>
                ))}
              </s-unordered-list>
            )}
          </s-banner>
        )}
        {test.data?.error && <s-banner tone="critical">{test.data.error}</s-banner>}

        <s-stack direction="inline" gap="small-200">
          <s-button variant="primary" loading={save.state !== "idle"} onClick={() => submit()}>
            Save
          </s-button>
          <s-button
            loading={test.state !== "idle"}
            onClick={() => test.submit({}, { method: "post", action: `/app/api/vendors/${vendor}/test`, encType: "application/json" })}
          >
            Test connection
          </s-button>
        </s-stack>
        <s-text color="subdued">Test connection uses the saved values — save first.</s-text>
      </s-stack>
    </s-section>
  );
}
