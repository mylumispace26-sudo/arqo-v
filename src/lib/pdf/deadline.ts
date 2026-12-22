// حدّ زمني لعمليات توليد PDF على السيرفر.
// Vercel يوقف الدالة عند انتهاء مهلتها دون رسالة، فيصل المتصفح ردًا غير مفهوم ولا يظهر أي سجل عن المرحلة المتعثرة.
// لذلك نحدد سقفًا داخليًا أقل من المهلة، فيُرجع الراوت خطأ مفهومًا مع اسم المرحلة التي توقفت عندها.

export class DeadlineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeadlineError";
  }
}

// يعيد نتيجة الوعد إن انتهى قبل المهلة، وإلا يرفض بخطأ DeadlineError.
// label تُستدعى عند انتهاء المهلة فقط، لتعيد اسم المرحلة الحالية.
export function withDeadline<T>(promise: Promise<T>, ms: number, label: () => string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError(`انتهت المهلة (${ms} ms) عند: ${label()}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
