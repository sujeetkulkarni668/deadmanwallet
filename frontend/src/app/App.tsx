import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import Landing from "@/pages/Landing";
import Connect from "@/pages/Connect";
import Dashboard from "@/pages/Dashboard";
import CreateVault from "@/pages/CreateVault";
import ClaimAssets from "@/pages/ClaimAssets";
import MyVault from "@/pages/MyVault";
import NotFound from "@/pages/NotFound";

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Landing />} />
        <Route path="connect" element={<Connect />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="create" element={<CreateVault />} />
        <Route path="claim">
          <Route index element={<ClaimAssets />} />
          <Route path=":id" element={<ClaimAssets />} />
        </Route>
        <Route path="vault">
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path=":id" element={<MyVault />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
