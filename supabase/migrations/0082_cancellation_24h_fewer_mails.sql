-- Ägarens besked 2026-12-18:
-- 1. En order kan avbrytas inom 24 timmar från köpet. Därefter får kunden returnera när paketet har kommit.
-- 2. Svara bara på det mejlet handlar om: ingen leveransstatus i svar om retur.
-- 3. Färre mejl till kunden. Allt kan slås på igen i admin → E-post → Automatiseringar.

update knowledge_base_entries
set content = regexp_replace(content, '- Avbryta:[^\n]*', $kb$- Avbryta: en order kan avbrytas inom 24 timmar från köpet, om den inte redan har skickats. Orderdatan visar sista tiden ("Kan avbrytas"). Det är tiden då kunden skrev som räknas.
  - Inom 24 timmar och inte skickad: skriv att vi har tagit emot avbokningen och att kunden får en bekräftelse när ordern är avbruten. Fyll i owner_action: "Avbryt order <nr> och återbetala, kunden avbokade inom 24 timmar".
  - Efter 24 timmar, eller om ordern redan har skickats: skriv vänligt att ordern inte längre kan avbrytas, men att kunden kan returnera den när paketet har kommit fram och har 14 dagar på sig från mottagandet. Be kunden höra av sig då, så hjälper vi till med returen. Säg inte att önskemålet har skickats vidare, och erbjud inte trappan (30, 40, 50 %) förrän kunden vill returnera.$kb$)
where title = 'Ändra adress eller avbryta beställning';

update knowledge_base_entries
set content = rtrim(content, E'\n') || $kb$
- Skriv bara om returen. Nämn inte spårning, leveransstatus eller att paketet är på väg, även om spårningen inte visar levererat: den som vill returnera har oftast redan fått varan.
$kb$
where title = 'Ångerrätt och retur' and content not like '%Skriv bara om returen%';

insert into email_automation_settings (key, enabled)
select k, false from unnest(array['order_processing', 'tracking_reminder', 'tracking_update', 'out_for_delivery', 'delivery_check', 'return_processing', 'refund_approved', 'case_closed']) k
on conflict (key) do update set enabled = false, updated_at = now();

select (select count(*) from knowledge_base_entries where content like '%inom 24 timmar från köpet%') as avbokning,
       (select count(*) from knowledge_base_entries where content like '%Skriv bara om returen%') as retur,
       (select string_agg(key, ', ' order by key) from email_automation_settings where not enabled) as avstangda;
