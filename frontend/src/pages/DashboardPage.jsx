import { useEffect, useState } from 'react';
import { Users, Building2, ClipboardCheck, Wallet } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LabelList } from 'recharts';
import DashboardCard from '../components/DashboardCard';
import ExportExcelButton from '../components/ExportExcelButton';
import api from '../services/api';
import { useSelector } from 'react-redux';
import { hasPermission } from '../services/permissions';

const formatRupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

const DashboardPage = () => {
  const user = useSelector((state) => state.auth.user);
  const [summary, setSummary] = useState({ stats: {}, recent: {} });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSummary = async () => {
      try {
        const { data } = await api.get('/dashboard/summary');
        setSummary(data.data);
      } catch (error) {
        console.error(error);
      } finally {
        setLoading(false);
      }
    };

    fetchSummary();
  }, []);

  const chartData = summary.recent?.employeeGrowth || [];
  const payrollChartData = summary.recent?.payrollGrowth || [];

  if (loading) return <div className="section-panel">Loading dashboard...</div>;

  return (
    <div>
      <div className="page-header">
        <h3>Dashboard</h3>
        <ExportExcelButton
          fileName="dashboard-report"
          visible={hasPermission(user, 'dashboard', 'export')}
          sheets={[
            {
              name: 'Summary',
              data: [
                ['Metric', 'Value'],
                ['Total Employees', summary.stats.totalEmployees || 0],
                ['Active Employees', summary.stats.activeEmployees || 0],
                ['Inactive Employees', summary.stats.inactiveEmployees || 0],
                ['Departments', summary.stats.departments || 0],
                ['Monthly Payroll', summary.stats.monthlyPayroll || 0],
              ],
            },
            {
              name: 'Employee Growth',
              data: [
                ['Month', 'Employees Joined'],
                ...chartData.map((item) => [item.name, item.employees]),
              ],
            },
            {
              name: 'Monthly Payroll',
              data: [
                ['Pay Period', 'Net Payroll'],
                ...payrollChartData.map((item) => [item.name, item.payroll]),
              ],
            },
          ]}
        />
      </div>
      <div className="dashboard-grid">
        <DashboardCard title="Total Employees" value={summary.stats.totalEmployees || 0} icon={<Users />} accent="blue" />
        <DashboardCard title="Active Employees" value={summary.stats.activeEmployees || 0} icon={<ClipboardCheck />} accent="green" />
        <DashboardCard title="Inactive Employees" value={summary.stats.inactiveEmployees || 0} icon={<Users />} accent="red" />
        <DashboardCard title="Departments" value={summary.stats.departments || 0} icon={<Building2 />} accent="orange" />
        <DashboardCard title="Monthly Payroll" value={formatRupees(summary.stats.monthlyPayroll)} icon={<Wallet />} accent="red" />
      </div>

      <div className="section-panel">
        <h4>Growth Overview</h4>
        <p className="text-muted">Employees joined each month</p>
        <div style={{ height: 300 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="employees" name="Employees Joined" fill="#1d4ed8" radius={[8, 8, 0, 0]}>
                <LabelList dataKey="employees" position="top" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="section-panel">
        <h4>Monthly Payroll</h4>
        <p className="text-muted">Net payroll by pay period (last six months)</p>
        {payrollChartData.some((item) => item.payroll > 0) ? (
          <div style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={payrollChartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis allowDecimals={false} width={90} tickFormatter={formatRupees} />
                <Tooltip formatter={(value) => [formatRupees(value), 'Net Payroll']} />
                <Bar dataKey="payroll" name="Net Payroll" fill="#20b26a" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="empty-state">No payroll records in the last six months</div>
        )}
      </div>
    </div>
  );
};

export default DashboardPage;
