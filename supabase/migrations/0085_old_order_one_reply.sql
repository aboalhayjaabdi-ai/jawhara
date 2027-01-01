-- Ägarens besked 2026-12-18: kunden får bara Klarna-mejlet vid retur av en gammal order. Skriver
-- kunden igen svarar Claude inte, utan ägaren flaggas.

update knowledge_base_entries
set content = replace(content,
  '- Har kunden redan fått texten i tråden: upprepa den inte, svara kort på det kunden frågar om.',
  '- Har kunden redan fått mejlet om att rapportera ett problem via Klarna: svara inte alls, oavsett vad kunden frågar. Anropa skip_thread med needs_owner true och skriv i reason vad kunden vill.')
where title = 'Retur av gammal order';
