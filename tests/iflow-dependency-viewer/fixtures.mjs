// Synthetic data using the configuration shape observed in Cloud Integration.
export const packages = ["Sales", "Finance", "Shared"].map((technicalName, i) => ({ technicalName, id: "ws" + i, title: ["Order Management", "Financial Operations", "Integration Services"][i] }));
export const artifacts = [
  [
    ["Orders", "Process orders"],
    ["Entry", "Receive order"],
    ["Review", "Validate requests"],
  ],
  [
    ["Billing", "Create invoice"],
    ["Ledger", "Post to ledger"],
    ["Return", "Issue credit"],
  ],
  [
    ["Core", "Shared utilities"],
    ["Remote", "Remote listener"],
    ["SharedLib", "Finance scripts", "ScriptCollection"],
  ],
].map((rows) => rows.map(([tooltip, name, type = "IFlow"]) => ({ id: "a" + tooltip, entityID: "e" + tooltip, tooltip, name, type, semanticVersion: "1.2.0" })));
const field = (value) => ({ value });
export function port(value, out = true, jms = false) {
  const key = jms ? (out ? "QueueName_outbound" : "QueueName_inbound") : "address";
  return { id: "channel", direction: field(out ? "Receiver" : "Sender"), adapterType: field(jms ? "JMS" : "ProcessDirect"), allAttributes: { [key]: field(value) } };
}
export function fixture(id) {
  const channels = {
    Orders: [port("/orders", false), port("/{{service}}"), port("/{{service}}")],
    Entry: [port("/orders")],
    Billing: [port("/invoice", false), port("finance.queue", true, true)],
    Ledger: [port("finance.queue", false, true), port("/orders")],
    Core: [port("/duplicate", false)],
    Remote: [port("/missing", false)],
    Return: [port("/duplicate", false)],
    Review: [port("/duplicate"), port("/missing"), port("/Invoice"), port("${header.route}"), port("{{missing}}"), port("{{apiKey}}"), port("HIDDEN")],
  };
  const scriptBundleId = ["Orders", "Billing"].includes(id) ? "SharedLib" : id === "Review" ? "NoSuchCollection" : "";
  const params = [
    ["service", "invoice"],
    ["queue", "finance.queue"],
    ["apiKey", "HIDDEN"],
  ].map(([key, value]) => ({ propertyObj: { key, value, defaultValue: "unused" }, listOfReferences: [{ id: "channel" }] }));
  return {
    runtimeLocationId: id === "Remote" ? "other" : "cloudintegration",
    iFlowModelTO: {
      propertyViewModel: {
        manifestContent: { "Bundle-SymbolicName": id + ";singleton:=true", "Bundle-Version": "1.2.0" },
        listOfDefaultChannelModel: channels[id] || [],
        listOfDefaultFlowElementModel: [{ allAttributes: { scriptBundleId: field(scriptBundleId) } }],
      },
      listOfExternalizedPropertiesModel: params,
    },
  };
}
