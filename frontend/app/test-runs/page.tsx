import TestRunsClient from "./TestRunsClient";

export const metadata = {
  title: "Test Runs - django-login-app",
  description: "Select and run test cases from a saved test run.",
};

export default function TestRunsPage() {
  return <TestRunsClient />;
}
