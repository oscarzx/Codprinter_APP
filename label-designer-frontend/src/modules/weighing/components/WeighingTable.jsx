export default function WeighingTable({ items, onEdit, onDelete }) {
  return (
    <div className="card">
      <div className="card-title">Lista de pesajes</div>

      {items.length === 0 ? (
        <div className="muted">No hay registros aún.</div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Báscula/Modelo</th>
                <th>Puerto/Conexión</th>
                <th style={{ width: 220 }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="muted">{p.scale || "—"}</td>
                  <td className="muted">{p.port || "—"}</td>
                  <td>
                    <div className="row-actions">
                      <button className="btn btn-secondary" type="button" onClick={() => onEdit(p)}>
                        Modificar
                      </button>
                      <button className="btn btn-danger" type="button" onClick={() => onDelete(p)}>
                        Borrar
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
