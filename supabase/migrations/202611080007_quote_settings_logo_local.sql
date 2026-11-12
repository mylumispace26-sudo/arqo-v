-- شعار عروض الأسعار: نفس قاعدة شعار الشركة (https للإنتاج، وعنوان التخزين المحلي للتطوير فقط).
alter table public.quote_settings drop constraint if exists quote_settings_logo_url_check;
alter table public.quote_settings add constraint quote_settings_logo_url_check check (
  logo_url is null
  or (
    char_length(logo_url) <= 2048
    and (
      logo_url ~ '^https://'
      or logo_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]+)?/'
    )
  )
);
