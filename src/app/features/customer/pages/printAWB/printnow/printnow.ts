import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, PLATFORM_ID, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { EMPTY, Subject, catchError, concatMap, exhaustMap, finalize, from, map, tap } from 'rxjs';
import { AuthService } from '../../../../../core/auth/auth.service';
import { decodeReportPdf } from '../../../../../shared/utils/report-pdf';
import { PrintAwbRequest, PrintAwbResponse } from '../../../interface/printAwb';
import { CustomerPrintAwbService } from '../../../service/customer-print-awb.service';

const PDF_CONTENT_CHECK_LIMIT = 8 * 1024 * 1024;

interface PrintSubmission {
  userId: string;
  userPwd: string;
  accountNumber: string;
  batchNumber: string;
  reportFile: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  selector: 'app-printnow',
  styleUrl: './printnow.css',
  templateUrl: './printnow.html',
})
export class Printnow {
  private readonly formBuilder = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly printService = inject(CustomerPrintAwbService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly printSubmissions = new Subject<PrintSubmission>();
  private reportObjectUrl: string | null = null;

  protected readonly isPrinting = signal(false);
  protected readonly printError = signal('');
  protected readonly reportDocument = signal<SafeResourceUrl | null>(null);
  protected readonly previewOpen = signal(false);
  protected readonly printedBatchNumber = signal('');
  protected readonly printedReportFile = signal('');
  protected readonly printFormats = [
    { label: 'A4 standard sheet (PDF)', report: 'PreAlertNormal.rpt' },
    { label: 'Thermal label', report: 'PreAlertLabel.rpt' },
    { label: 'Special label layout', report: 'PreAlertLabelSpl.rpt' },
    { label: 'Label with package grid', report: 'PreAlertLabelPackage.rpt' },
    { label: 'Label with instructions', report: 'PreAlertLabelIns.rpt' },
  ];

  protected readonly form = this.formBuilder.group({
    batchNumber: ['', Validators.required],
    reportFile: ['', Validators.required],
  });

  constructor() {
    this.connectPrintFlow();
    this.destroyRef.onDestroy(() => this.releaseReportDocument());
  }

  protected printAwb(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.isPrinting()) return;

    const currentUser = this.authService.currentUser();
    if (!currentUser?.apiUserId || !currentUser.apiUserPassword || !currentUser.accountNumber) {
      this.printError.set('Your sign-in session is missing account details. Sign in with your customer account and retry.');
      return;
    }

    const batchNumber = this.form.controls.batchNumber.value?.trim() ?? '';
    const reportFile = this.form.controls.reportFile.value ?? '';
    if (!batchNumber || !reportFile) return;

    this.printError.set('');
    this.printSubmissions.next({
      userId: currentUser.apiUserId,
      userPwd: currentUser.apiUserPassword,
      accountNumber: currentUser.accountNumber,
      batchNumber,
      reportFile,
    });
  }

  protected controlInvalid(control: typeof this.form.controls.batchNumber | typeof this.form.controls.reportFile): boolean {
    return control.invalid && control.touched;
  }

  protected formatLabel(reportFile: string): string {
    return this.printFormats.find((format) => format.report === reportFile)?.label ?? 'Selected format';
  }

  protected closePreview(): void {
    this.previewOpen.set(false);
  }

  protected showPreview(): void {
    if (this.reportDocument()) this.previewOpen.set(true);
  }

  protected downloadPdf(): void {
    if (!this.reportObjectUrl || !isPlatformBrowser(this.platformId)) return;

    const safeBatchNumber = this.printedBatchNumber().replace(/[^a-zA-Z0-9_-]/g, '_') || 'shipment';
    const downloadLink = this.document.createElement('a');
    downloadLink.href = this.reportObjectUrl;
    downloadLink.download = `AWB-${safeBatchNumber}.pdf`;
    downloadLink.style.display = 'none';
    this.document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();
  }

  private connectPrintFlow(): void {
    this.printSubmissions.pipe(
      exhaustMap((submission) => {
        this.isPrinting.set(true);
        this.printError.set('');
        this.previewOpen.set(false);
        this.releaseReportDocument();

        return this.printService.printAwb(this.buildRequest(submission)).pipe(
          map((response) => this.validatePrintResponse(response)),
          concatMap((response) => from(this.setReportDocument(response.ReportDoc)).pipe(map(() => response))),
          tap((response) => {
            this.printedBatchNumber.set(submission.batchNumber);
            this.printedReportFile.set(submission.reportFile);
            this.previewOpen.set(true);
          }),
          catchError((error: unknown) => {
            this.printError.set(this.readApiError(error, 'The AWB could not be printed. Check the batch number and try again.'));
            return EMPTY;
          }),
          finalize(() => this.isPrinting.set(false)),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe();
  }

  private buildRequest(submission: PrintSubmission): PrintAwbRequest {
    return {
      UserID: submission.userId,
      UserPwd: submission.userPwd,
      UsrDtls: submission.accountNumber,
      SysDtls: submission.userId,
      Batch_Numbr: submission.batchNumber,
      ActiveDataBase: 'Integraontrack',
      ReportSelectionFormula: '',
      PrintOption: 'PDF',
      ReportPath: 'OPS',
      COMPANY: 'EGYPT EXPRESS',
      ADDRESS: '',
      LOGIN: submission.userId,
      Title: 'AWB',
      ReportFile: submission.reportFile,
    };
  }

  private validatePrintResponse(response: PrintAwbResponse): PrintAwbResponse {
    if (String(response.Code).trim() !== '1' || response.Description?.trim().toUpperCase() !== 'SUCCESS') {
      const description = response.Description?.trim() ?? '';
      if (/not found|no data|empty|invalid|does not exist/i.test(description)) {
        throw new Error(this.emptyAwbMessage());
      }
      throw new Error(description || 'The AWB could not be printed. Please check the AWB number above and try again.');
    }
    if (!response.ReportDoc?.trim()) {
      throw new Error(this.emptyAwbMessage());
    }
    return response;
  }

  private async setReportDocument(reportDoc: string): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) throw new Error('The PDF preview is unavailable in this browser session.');

    const pdfBytes = decodeReportPdf(reportDoc);
    const contentStatus = await this.hasVisiblePdfContent(pdfBytes);
    if (contentStatus === false) {
      throw new Error(this.emptyAwbMessage());
    }

    const objectUrl = URL.createObjectURL(new Blob([pdfBytes], { type: 'application/pdf' }));

    this.reportObjectUrl = objectUrl;
    this.reportDocument.set(this.sanitizer.bypassSecurityTrustResourceUrl(objectUrl));
  }

  private async hasVisiblePdfContent(pdfBytes: Uint8Array): Promise<boolean | null> {
    if (pdfBytes.byteLength > PDF_CONTENT_CHECK_LIMIT) return null;
    const pdfText = new TextDecoder('latin1').decode(pdfBytes);
    const streamMarker = /stream(?:\r\n|\n|\r)/g;
    let inspectedStreams = 0;
    let hasUninspectedStreams = false;
    let remainingBytes = PDF_CONTENT_CHECK_LIMIT;
    let marker: RegExpExecArray | null;

    while ((marker = streamMarker.exec(pdfText)) !== null) {
      const streamStart = marker.index + marker[0].length;
      const streamEnd = pdfText.indexOf('endstream', streamStart);
      if (streamEnd < 0) break;

      const dictionaryStart = pdfText.lastIndexOf('<<', marker.index);
      const objectEnd = pdfText.lastIndexOf('endobj', marker.index);
      const dictionary = pdfText.slice(Math.max(dictionaryStart, objectEnd + 6), marker.index);
      const payloadEnd = pdfText[streamEnd - 2] === '\r' && pdfText[streamEnd - 1] === '\n'
        ? streamEnd - 2
        : streamEnd - 1;
      const streamBytes = pdfBytes.subarray(streamStart, payloadEnd);
      let contentBytes = streamBytes;

      if (/\/FlateDecode\b/.test(dictionary)) {
        try {
          const inflated = await this.inflatePdfStream(streamBytes, remainingBytes);
          if (!inflated) return null;
          contentBytes = inflated;
        } catch {
          hasUninspectedStreams = true;
          streamMarker.lastIndex = streamEnd + 'endstream'.length;
          continue;
        }
      } else if (/\/Filter\b/.test(dictionary)) {
        hasUninspectedStreams = true;
        streamMarker.lastIndex = streamEnd + 'endstream'.length;
        continue;
      }

      remainingBytes -= contentBytes.byteLength;
      if (remainingBytes < 0) return null;
      inspectedStreams += 1;
      const content = new TextDecoder('latin1').decode(contentBytes);
      if (this.hasVisibleContentOperators(content)) return true;
      streamMarker.lastIndex = streamEnd + 'endstream'.length;
    }

    if (inspectedStreams === 0 || hasUninspectedStreams) return null;
    return false;
  }

  private async inflatePdfStream(bytes: Uint8Array, limit: number): Promise<Uint8Array | null> {
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    const compressed = new Blob([buffer]).stream();
    const reader = compressed.pipeThrough(new DecompressionStream('deflate')).getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const content = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      content.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return content;
  }

  private hasVisibleContentOperators(content: string): boolean {
    const hasText = /\bBT\b/.test(content) && /\b(?:Tj|TJ)\b/.test(content);
    const hasGraphics = /(?:^|\s)(?:S|s|f|F|f\*|B|B\*|b|b\*)\s/.test(content)
      || /\b(?:Do|sh)\b/.test(content);
    return hasText || hasGraphics;
  }

  private emptyAwbMessage(): string {
    return 'No shipment data was found for this AWB. Please check the AWB number above and try again.';
  }

  private releaseReportDocument(): void {
    if (this.reportObjectUrl && isPlatformBrowser(this.platformId)) {
      URL.revokeObjectURL(this.reportObjectUrl);
    }
    this.reportObjectUrl = null;
    this.reportDocument.set(null);
    this.printedBatchNumber.set('');
    this.printedReportFile.set('');
  }

  private readApiError(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      const body = error.error as { Description?: string } | null;
      return body?.Description?.trim() || fallback;
    }
    if (error instanceof Error && error.message) return error.message;
    return fallback;
  }
}
