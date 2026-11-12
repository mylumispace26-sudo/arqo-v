"use client";

import type { ImgHTMLAttributes } from "react";

// صورة اختيارية (ختم، توقيع، شعار). إن غاب الملف تُخفى الصورة بدل ظهور أيقونة مكسورة،
// ولا تتعطل الطباعة لأن الباقي من المستند لا يعتمد عليها.
export function OptionalImage(props: ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <img
      {...props}
      onError={(event) => {
        event.currentTarget.style.display = "none";
        props.onError?.(event);
      }}
    />
  );
}
