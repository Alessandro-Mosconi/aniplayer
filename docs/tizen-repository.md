# Repository Tizen per TV-Store

Il repository indipendente per [Apps2Samsung e TV-Store](https://github.com/Apps2Samsung/TV-Store) è predisposto su GitHub Pages in `tizen/repository.json.signed`. La pubblicazione è attiva solo dopo aver configurato il secret descritto sotto. L'installazione e l'aggiornamento dipendono da TV-Store e dalla configurazione della singola TV; il repository non consente all'app di installarsi da sola.

## Configurazione del repository

1. Generare una chiave RSA privata di almeno 3072 bit e conservarne una copia sicura fuori dal repository. La chiave firma l'indice, non il pacchetto della TV. Non è il certificato Samsung e non va condivisa con gli utenti.
2. Inserire il contenuto PEM della chiave nel secret GitHub Actions `TIZEN_REPOSITORY_KEY` dell'ambiente `github-pages` oppure del repository. Non commettere la chiave.
3. Eseguire il workflow GitHub Pages. Pubblica la chiave pubblica e il repository firmato insieme al sito e al repository webOS; le esecuzioni giornaliere rinnovano la firma anche in assenza di release. GitHub può disabilitare le esecuzioni pianificate dopo lunghi periodi di inattività: verificarne lo stato.
4. Verificare e comunicare in modo affidabile agli utenti il fingerprint SHA-256 della chiave pubblica visualizzato nel log del workflow. Gli utenti devono confrontarlo al momento dell'aggiunta della sorgente.

La release stabile deve includere `AnimePlayer.wgt`. Il workflow scarica il pacchetto, verifica hash e dimensione rispetto a GitHub e legge identità, versione e versione Tizen richiesta dal suo `config.xml`. Se i controlli falliscono, la pubblicazione fallisce invece di sostituire il sito già pubblicato con un repository non valido. La chiave deve rimanere stabile: se cambia, i client richiedono una nuova approvazione.

## Uso sulla TV

Seguire le istruzioni ufficiali di [TV-Store](https://github.com/Apps2Samsung/TV-Store) per l'installazione e l'attivazione iniziale; aggiungere poi in Apps2Samsung l'URL `https://alessandro-mosconi.github.io/aniplayer/tizen/repository.json.signed` e trasferire la sorgente a TV-Store. Confermare il fingerprint solo dopo averlo confrontato con quello comunicato dal proprietario.

TV-Store è un progetto di terze parti e la sua attivazione comporta l'uso dei certificati di firma sulla TV. Prima di provare un aggiornamento dell'installazione esistente, esportare un backup dei dati di AniPlayer e verificare la compatibilità della firma con l'installazione attuale: una reinstallazione può cancellare i dati locali. La presenza dei file del repository non conferma che l'aggiornamento sia stato provato sul dispositivo.
