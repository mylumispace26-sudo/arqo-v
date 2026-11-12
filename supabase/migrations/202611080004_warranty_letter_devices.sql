-- خطاب الضمان يحمل عدة أجهزة: تحويل الجهاز الواحد إلى قائمة أجهزة محفوظة كـ JSON.
alter table public.warranty_letters add column if not exists devices jsonb;

update public.warranty_letters
set devices = jsonb_build_array(jsonb_build_object('name', device_name, 'serial', serial_number))
where devices is null;

alter table public.warranty_letters alter column devices set not null;
alter table public.warranty_letters
  add constraint warranty_letters_devices_check
  check (jsonb_typeof(devices) = 'array' and jsonb_array_length(devices) between 1 and 50);

alter table public.warranty_letters drop column device_name;
alter table public.warranty_letters drop column serial_number;
