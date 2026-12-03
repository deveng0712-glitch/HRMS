const DashboardCard = ({ title, value, icon, accent = 'blue' }) => (
  <div className="card dashboard-card">
    <div className="card-body d-flex justify-content-between align-items-center">
      <div>
        <small className="text-muted">{title}</small>
        <h3>{value}</h3>
      </div>
      <div className={`icon-box ${accent}`}>{icon}</div>
    </div>
  </div>
);

export default DashboardCard;
