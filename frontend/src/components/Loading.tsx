export default function Loading({ label }: { label: string }) {
  return (
    <div className="empty" role="status">
      <span className="spinner" />
      <p>{label}</p>
    </div>
  );
}
