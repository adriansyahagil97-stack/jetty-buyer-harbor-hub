# JettFlow report formats (as approved, copied from the stage-1 plan)

## 1. Daily Activity (one report per barge)

```text
DAILY ACTIVITY  <NAMA BUYER>
--------------------------------------------
BARGE <kode urutan sandar>
JETTY <nomor>
COB : <nilai> MT
-------------------------------------
DATE : <tanggal>
SHIFT : <1 (SIANG) / 2 (MALAM)>
-------------------------------------
TB : <nama TB>
BG : <nama BG>
-------------------------------------
*-ARV : jj:mm / dd-mm-yyyy*
*-A/S : ...*
*-COMM : ...*
*-COMP : ...*
*-FINAL DRAFT : ...*
*-CSOF : ...*

*=====REMARK=====*
<hari, tanggal>
<jj:mm keterangan, urut waktu>

TEMPERATURE :
Gunung 1 : ...
DRAFT
FWD : ...
MD : ...
AFT : ...

*=====MASTER JETTY=====*
*(PT. SEN)*
<nama>
```

- Sections with no data stay empty; an empty draft is written "-".
- Remark lines keep the original wording of the message, only sorted by time.
- WhatsApp asterisks (bold) are copied as-is.

## 2. Short berthing report

```text
*JETTY <nomor>*
*Barge <kode urutan sandar>,*
*dd-mm-yyyy*
jj:mm <keterangan>
TB <nama TB>
BG <nama BG>
```
