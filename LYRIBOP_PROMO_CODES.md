# LyriBop single-use offer codes

Prepared November 10, 2026. Not live until deployment is approved and verified.

Admin → Offer Codes creates 1–100 unique codes per batch: one free complete song or 1–99% off. Each code is single-use. Optional expiration uses the Admin's local time; an empty date means no expiration. Optional batch label is internal. Copy/download the generated list before leaving: only hashes and final four characters are stored. Full codes cannot be retrieved later. Anyone holding a code can redeem it; no recipient restriction.

Customer: create a preview, select one song, enter the code and Apply Code. Original price, discount and final total appear. Complete Free Order redeems a free code at $0 without a payment provider. Percentage codes use the existing PayPal/Venmo/card checkout with a server-calculated price. Album cover and printable lyrics remain included. Extra-version upgrades and stacking are excluded; remove the extra-version selection first. Referral association is retained and any commission uses the actual discounted order price, not the undiscounted price.

A quote does not reserve or use a code. Starting a discounted checkout locks the code to that order and freezes its total. Only verified PayPal capture marks it redeemed. Free checkout updates order completion and code redemption atomically. Concurrent use for another order fails. Repeating a completed free request on the same order returns its prior success without another redemption; confirmation email uses the existing durable guard.

Held codes are never automatically released, including abandoned, canceled or uncertain PayPal requests. They remain usable only for the original order with its original code, even after the offer expiry. This conservative first version avoids reissuing a code whose payment could still complete. Available codes can be disabled. Redeemed or held codes cannot be reset, and refunds do not automatically reissue codes. Reclaiming held codes requires a future verified provider-cancellation workflow; do not manually reset state.

History shows the latest 1,000 code endings, offer, batch label, status, expiration and linked order. No production codes have been issued by this implementation work. Existing orders are not changed by installing storage.

Implementation: additive promo_codes table; orders promo_id, promo_base_amount, promo_completed_at. Admin Basic authentication plus exact Origin on mutations. Customer preview token, exact Origin and existing payment rate limit. Codes use 96 random bits and SHA-256 storage. SQL row locks and transactions serialize claims. Prices are calculated in integer cents; client totals are ignored. No secret/code logging. Regular PayPal checkout freezes the price before provider access; extra-version writes also reject a checkout that began concurrently.

Verification: user-run isolated PostgreSQL evidence /private/tmp/lyribop-hosted-check.g9gSIF/test-results.log: all 3 checks passed, including simultaneous two-order free redemption, durable code/payment state, amount mismatch refusal, exact discounted capture and restart. Added separate actual PayPal create-handler mocked check passes for normal price, discounted server price, invalid preview and wrong Origin. Existing customer-confirmation, Admin arrival-alert and six Gmail checks pass. Native Safari sample layout reviewed; no real promotion, payment or customer email generated. Local database launches from this tool are blocked by macOS shared-memory restrictions; the user-run isolated evidence is authoritative for PostgreSQL checks.


### Offer Codes Deployed and Verified — November 10, 2026

Bill approved deployment. Initial source3be3fe3 deployed,live read-only storage check returned promo_storage_ready:true,codes_issued:0. LiveAdmininspection caught injected script tags inside existing print-template strings; correctedscriptplacementtoexactlyoneattheactualdocumentend,added tests/promo-pages.mjs validating browser-visible inline scripts forAdmin/customerpage. Testpassed. Correctiond0fe79716bc05a9686db4aa6bf6e6ac1dea54357 deployed dep-dbpk423ncjis7394e0r0 observed Deploy succeeded|Live. FreshAdminURL ?release=d0fe797 visibly opens Offer Codes panel with quantity,Create,disabledCopy/Download,history; oldSafari tabcache initially showedpreviousnavigation. Live customerorderHTML read-onlycheck passedcodefield/singleexternalscript/inlineJSparse; unauthenticatedAdminhistoryreturns401. No live codesissued,productioncheckout/payment/emailcreated. Existingorders/schedulesnotmodifiedbyagent. Firstactualvoucherredemptionstillunperformed; isolatedrealPGandmockedpaymentchecksareverificationevidence,notrealpayment. Fullcodecopy/downloadonce and heldPayPalcodeboundtooriginalorderlimitationsdocumentedinLYRIBOP_PROMO_CODES.md. Temporarysamplepreviewserverstopped.


### Labeled Automatic Code Downloads Prepared — November 10, 2026

Bill askedautomaticdownloadtocodesfolder/identification,thenclarifiedhecanmovefilesafterdownload. Browserfolderpreferencesunchanged. Prepared automatic download request aftersuccessfulbatchcreation plusmanualDownloadfallback. Filenames identifyoffer,batchlabel,Easterndate,batchIDsuffix; textfile includesoffer,label,created/expirationEastern,quantity,batchID,exactcodes. CopyCodesstillcopiescodesonly. Browsermayblockautomaticdownload;UItruthfullysaysrequested/checkDownloads,usemanualbuttonifblocked. Fullcodesremainonlyincreationbrowser/hash-onlydatabase,noextraAdminAPI/livecodecreation. New public/promo-download.js pureformatter tests passfree/percent/sanitizedlabels/Easterndate/expiry/exactcodes; HTMLscriptboundaryregressioncheckpasses. Sourcepreparednotyetdeployed;previousOfferCodesliveunchanged.


### Labeled Code Downloads Live — November 10, 2026

Bill approveddeploy. Render dep-dbpkavs9v7es73f54sbg observed Deploy succeeded|Live exact85da5cf27a35dd8403b27019a9c2c88238fce81a. Read-onlypublicassetcheckverifiedliveformatterproducesoffer/batchlabel/Easterndate/batchIDsuffixfilenameandtextmetadata; liveAdminscriptcontainsautomaticdownloadwiringandparses. AddedactualAdmincreationmockedflowtest:onePOST/oneautomaticdownloadrequest;manualDownloadcopiesexistingbatchwithoutissuingmorecodes. Formatter,flowandHTMLboundary3checkspass0fail0skip. Browserfolderunchanged;Billwillmovefilesmanually. No livecodecreation/download/promotion/payment/emailduringdeploymentchecks. Browsercanblockautomaticdownloads;manualDownloadfallbackremains. Everything savedGitHub.


### First Approved Promo Code Issued — November 10, 2026

Bill requestedone50%-offcodeandselected30-dayexpiry. PreparedAdminformpercent50,quantity1,label50%OffNovember10. NativeSafaridatetimeentryleftday/yearsegmentsunsetdespiteplaceholderdisplay;formvalidationrejectedbeforePOST,nocodeissuedbythatattempt. StoppedUIretryandusedexistingverifiedPromoCodes.create servicethroughauthenticatedRenderShellwithquantity1,kindpercent,percent50,expiry2026-12-11T04:59:00Z (December10,11:59PMEastern),label50%Off-November10. Preflightmatchinglabelabsent;onecallcreatedbatchaa27c9d2-466a-4a6a-bd59-4f12926f2793. Read-onlyDBverifiedcount1,ending78AC,percent50,stateavailable,exactexpiry. FullcodeNOTstoredinGit/ledger. Savedandreadbackverifiedprivate0600file /Users/billdonofrio/Downloads/LyriBop-Codes_50-Percent-Off_50-Off-November-10_2026-11-10_aa27c9d2.txt usingexistingformatter. UsercanmovefiletoCodesfolder. No voucherredemption/payment/order/emailcreated. BrowserautomaticdownloadnotusedforthisCLI-createdbatch.


### Safari Expiry Fixed and Free-Song Code Issued Onscreen — November 10, 2026

Bill requestedonefree-songcodeandwantedtoseeitgenerated;selectedsameDecember10expiry. NativeSafaridatetimeagainleftunsetday/yearsegments,formreportedInvalidvaluebeforePOST;nofreecodecreatedbyfailedattempt. Stoppedrepeatinghandoffs,replacednativecontrolwithplain-textYYYY-MM-DDHH:MMlocalinputandstrictcomplete/calendarround-tripvalidation. Fourfocusedformatter/actualAdminflow/expiry/HTMLscriptchecks pass. Sourceffa69a9cfedc7f35db3a73e5e28821f08a6e2468 deployed dep-dbpkjphsrm7s73anh54g observedDeploysucceeded|Live.

FreshAdmin ?release=ffa69a9:visiblyselectedFreecompleteSong,quantity1,labelFreeSong-November10,expiry2026-12-1023:59. ClickedCreateCodesandconfirmedexistingpromptonce. UIdisplayedCreated1codes,onefullcode,historyFreeSongavailable,expiry12/10/202611:59PM. Batchprefixeb6b457e,codeending674E. FullcodeNOTinGit/ledger. SafariDownloadsvisuallyconfirmedLyriBop-Codes_Free-Song_Free-Song-November-10_2026-11-10_eb6b457e.txt,429bytes. Noredeem/payment/order/email. ThisonecreatedthroughvisibleAdminandautomaticdownload,notCLI. Prior50%-offcodeending78ACremainsavailableinvisiblehistory. Browserdownloadfolderunchanged.


### Avery giveaway cards — December 5, 2026

Four approved 5 × 3 inch designs added to Admin → Offer Codes: Original gift card, Elegant keepsake, Cheerful music ticket, Clean and simple. A newly created free-song batch selects itself for printing; existing saved free-song code-list text downloads can be loaded locally. Cards use the exact complete unique codes, three per Letter sheet with 1 inch top and 1.75 inch side margins. Final partial sheets do not repeat codes. Percentage offers, malformed/duplicate lists, and expired current batches are rejected. Imported legacy lists preserve the Eastern expiry label; their current redeemed/disabled status cannot be checked from the download, so Admin instructs checking Offer Code History before distribution. Printing creates no codes and does not redeem them. Full codes stay in the browser/download; no new server route, database migration, or code storage added.

Print at 100% / Actual Size, Letter portrait, headers/footers off; test on plain paper before using Avery 5388 stock. Browser popup permission may be required for the sheet. Local visual QA covered all four designs with full-length invalid test codes and expiration labels; focused tests cover list validation, unique sheet grouping, download compatibility, escaping, and existing promo behavior. No live codes, emails, purchases, or redemptions were created for testing.


### Simple expiration choices — December 5, 2026

Replaced formatted date/time text entry with No expiration (default) or Choose a date, using named month/day/year dropdowns. Day choices adapt to month and leap year. Expiration is the selected local calendar day's end (23:59:59.999); past and incomplete selections fail before the confirmation or API request. Confirmation states quantity and a readable expiration date. Existing issued codes unchanged. Updated script URLs avoid stale cached format controls. Local browser verified January 27, 2027 selection; focused tests verify no-expiry, leap days, incomplete/invalid/past dates and no extra POST on validation failure. No production codes created by this update.


### Short codes and private QR links — December 5, 2026

Future offers use LB-XXXX-XXXX-XXXX: twelve independent uniformly random base32 characters (60 bits) without I/O/0/1. Existing LB-24hex codes retain their exact normalization/hash and remain valid. Short entry accepts lowercase, spaces and missing grouping. Server still hashes codes and enforces single-use status, origin checks and checkout limiting. No schema change or reissue of existing codes. QR is generated locally with the existing node-qrcode 1.5.4 encoder, bundled with licenses; no outside QR service receives codes. QR points to the working customer order page at https://admin.lyribop.com/order.html#offer=...; the fragment avoids HTTP URL/query logs. The customer page only prefills the field and explains Apply Code after creating/selecting a preview. No quote or redemption occurs on scan. Customer must apply then confirm checkout. QR-bearing links and PDFs are private vouchers.

All four Avery styles gain a large code box, approximately one-inch QR, instructions and optional expiry. A loaded batch preview shows its first actual code. Print button waits for artwork decoding; print instructions explicitly require single-sided, Actual Size and headers/footers off. Existing saved long-code lists can be reprinted with QR without generating replacement codes. Local visual QA covered all styles and both formats; an independent ZXing decoder recovered all four test links from the actual browser screenshot. Native Vision decoder unavailable under current environment; ZXing used instead. Tests cover both format normalization, code generation, legacy compatibility, unique printing, QR fragment links and scan-prefill with zero automatic requests. No live codes issued, redeemed or disabled.


### Approved QR inside the code box — December 5, 2026

Applied Bill's approved rendering to all four card styles: one rounded box contains the code, expiration and QR; instructions sit below. QR remains approximately one inch and retains its quiet zone. Short-code text remains large; original long codes use smaller type to fit the same box. No-batch design preview uses a clearly labeled SAMPLE QR linking to the homepage; printable batches always use each actual voucher's redemption link. Existing offers, code generation and customer redemption behavior unchanged. Live deployment verification pending.
