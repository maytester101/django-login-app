export const OPENCLAW_MODEL_ROLES = [
  { id: "manager", label: "Manager (draft-plan charter)" },
  { id: "api-tester", label: "API tester" },
  { id: "security-tester", label: "Security tester" },
  { id: "ui-tester", label: "UI tester" },
  { id: "data-tester", label: "Data tester" },
  { id: "exploratory-tester", label: "Exploratory tester" },
] as const;

export type OpenClawModelRole = (typeof OPENCLAW_MODEL_ROLES)[number]["id"];
