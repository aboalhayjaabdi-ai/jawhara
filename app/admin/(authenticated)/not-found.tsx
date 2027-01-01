import Link from "next/link";

export default function AdminNotFound() {
  return (
    <div className="adm-page-narrow">
      <div className="adm-card px-6 py-10 text-center">
        <h1 className="text-base font-semibold text-gray-900">Hittades inte</h1>
        <p className="mx-auto mt-1 max-w-sm text-[13px] text-gray-500">
          Det du letar efter finns inte längre eller har flyttats. Använd sökningen för att hitta rätt order, kund eller produkt.
        </p>
        <div className="mt-5 flex justify-center">
          <Link href="/admin" className="adm-btn">
            Till startsidan
          </Link>
        </div>
      </div>
    </div>
  );
}
