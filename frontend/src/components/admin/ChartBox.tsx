export default function ChartBox({
  title,
  note,
  empty,
  children,
}: {
  title: string;
  note: string;
  empty?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="box">
      <h2 className="mb-1!">{title}</h2>
      <p className="hint mb-4">{note}</p>
      {empty ? <p className="py-8 text-center">Nothing in this period.</p> : children}
    </section>
  );
}
