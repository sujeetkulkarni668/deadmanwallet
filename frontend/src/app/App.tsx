import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import Landing from "@/pages/Landing";
import Connect from "@/pages/Connect";
import Dashboard from "@/pages/Dashboard";
import CreateVault from "@/pages/CreateVault";
import MyVault from "@/pages/MyVault";
import Beneficiaries from "@/pages/Beneficiaries";
import Guardians from "@/pages/Guardians";
import Assets from "@/pages/Assets";
import DigitalLegacy from "@/pages/DigitalLegacy";
import SecurityCenter from "@/pages/SecurityCenter";
import History from "@/pages/History";
import Settings from "@/pages/Settings";
import NotFound from "@/pages/NotFound";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Landing />} />
        <Route path="connect" element={<Connect />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="create" element={<CreateVault />} />
        <Route path="settings" element={<Settings />} />
        <Route path="vault">
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path=":address" element={<MyVault />} />
          <Route path=":address/beneficiaries" element={<Beneficiaries />} />
          <Route path=":address/guardians" element={<Guardians />} />
          <Route path=":address/assets" element={<Assets />} />
          <Route path=":address/legacy" element={<DigitalLegacy />} />
          <Route path=":address/security" element={<SecurityCenter />} />
          <Route path=":address/history" element={<History />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
