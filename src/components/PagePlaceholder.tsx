import { BrandMark } from "./BrandMark";

// 任務 01 的空白頁：只用來確認 token、字型套上了。各頁的實際畫面在任務 09–11 取代。
export function PagePlaceholder({ title }: { title: string }) {
  return (
    <main className="flex min-h-screen flex-col gap-s4 p-s4">
      <header className="flex items-center gap-s2 font-bold">
        <BrandMark className="size-[18px]" />
        StepTrace
      </header>
      <section className="rounded-card border border-line bg-paper p-s4">
        <h1 className="text-15 font-bold">{title}</h1>
        <p className="text-12 text-text-3">尚未實作</p>
        <p className="num mt-s3 text-num-44 font-bold text-text">00:00</p>
      </section>
    </main>
  );
}
