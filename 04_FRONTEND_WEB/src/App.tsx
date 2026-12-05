import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./lib/auth";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Employees from "./pages/Employees";
import Accounts from "./pages/Accounts";
import Shifts from "./pages/Shifts";
import Attendance from "./pages/Attendance";
import Leave from "./pages/Leave";
import Payroll from "./pages/Payroll";
import Policies from "./pages/Policies";
import Reports from "./pages/Reports";
import Contracts from "./pages/Contracts";
import Profile from "./pages/Profile";
import { Denied } from "./components/ui";
import { ReactNode } from "react";

function G({ perms, children }: { perms: string[]; children: ReactNode }) {
  const { can } = useAuth();
  return can(...perms) ? <>{children}</> : <Denied />;
}

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="p-10 text-center text-slate-400">Đang tải...</div>;
  if (!user) return <Routes><Route path="*" element={<Login />} /></Routes>;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="profile" element={<Profile />} />
        <Route path="accounts" element={<G perms={["account.manage"]}><Accounts /></G>} />
        <Route path="employees" element={(["worker","office_staff"].includes(user.role)) ? <Navigate to="/profile" replace /> : <G perms={["employee.view"]}><Employees /></G>} />
        <Route path="shifts" element={<G perms={["shift.view"]}><Shifts /></G>} />
        <Route path="attendance" element={<G perms={["attendance.view"]}><Attendance /></G>} />
        <Route path="leave" element={<G perms={["leave.create", "ot.view"]}><Leave /></G>} />
        <Route path="payroll" element={<G perms={["payroll.view", "payslip.view_self"]}><Payroll /></G>} />
        <Route path="my-payslip" element={<G perms={["payslip.view_self"]}><Payroll selfOnly /></G>} />
        <Route path="policies" element={<G perms={["policy.view"]}><Policies /></G>} />
        <Route path="contracts" element={<G perms={["contract.view"]}><Contracts /></G>} />
        <Route path="reports" element={<G perms={["report.view"]}><Reports /></G>} />
        <Route path="login" element={<Navigate to="/" />} />
      </Route>
    </Routes>
  );
}
