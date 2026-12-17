export default function Card({ children, className = '', ...props }) {
  return (
    <section
      className={`rounded-lg border border-[#272e38] bg-[#11151c] ${className}`}
      {...props}
    >
      {children}
    </section>
  );
}
