-- شعار الشركة: يبقى إلزام https للإنتاج، مع السماح بعنوان التخزين المحلي للتطوير فقط (127.0.0.1 أو localhost عبر http).
alter table public.organizations drop constraint if exists organizations_logo_url_check;
alter table public.organizations add constraint organizations_logo_url_check check (
  logo_url is null
  or (
    char_length(logo_url) <= 2048
    and (
      logo_url ~ '^https://'
      or logo_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/'
    )
  )
);
