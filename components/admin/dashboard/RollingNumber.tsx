// Rolling number: each digit is a strip of 0-9 that rolls to its place once,
// in CSS (app/admin/admin.css, `.admin-roll`), so it costs no JavaScript and
// the server HTML already holds the final value. Screen readers get the plain
// number; reduced motion gets it without the roll.

const DIGITS = "0123456789";

export default function RollingNumber({ value, className }: { value: string; className?: string }) {
  return (
    <span className={className}>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="inline-flex h-[1em] overflow-hidden leading-none">
        {[...value].map((char, index) =>
          DIGITS.includes(char) ? (
            <span key={index} className="admin-roll flex flex-col" style={{ transform: `translateY(-${Number(char) * 10}%)`, animationDelay: `${index * 40}ms` }}>
              {[...DIGITS].map((digit) => (
                <span key={digit} className="block h-[1em]">
                  {digit}
                </span>
              ))}
            </span>
          ) : (
            <span key={index}>{char}</span>
          )
        )}
      </span>
    </span>
  );
}
