import ChartsClient from "./ChartsClient";

export const metadata = {
  title: "Charts - django-login-app",
  description: "Public charts from anonymous community login data.",
};

export default function ChartsPage() {
  return <ChartsClient />;
}
