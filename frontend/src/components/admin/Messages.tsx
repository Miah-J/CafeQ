/** The result of the last thing the admin did, and any error. */
export default function Messages({
  done,
  errors,
}: {
  done?: string;
  errors: Array<string | undefined>;
}) {
  const error = errors.find(Boolean);
  if (error) {
    return (
      <p className="notice bad" role="alert">
        {error}
      </p>
    );
  }
  return done ? (
    <p className="notice good" role="status">
      {done}
    </p>
  ) : null;
}
