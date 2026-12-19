import { Component, inject, Input, Output, EventEmitter } from '@angular/core';
import {
  Material,
  MaterialService,
} from '../../../../core/services/material.service';
import { RetailerService } from '../../../../core/services/retailer.service';
import { TransactionService } from '../../../../core/services/transaction.service';
import { paiseToRupeeText, subtract, sum } from '../../../../core/money';
import { PaisePipe } from '../../../../shared/pipes/paise.pipe';
import { MaterialDetailGroup } from '../../models/material.model';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DatePipe } from '@angular/common';
import { NzIconModule } from 'ng-zorro-antd/icon';
import { NzPopconfirmModule } from 'ng-zorro-antd/popconfirm';

// Indian digit grouping for exact paise, without floating point.
function formatRupees(paise: number): string {
  const [whole, fraction] = paiseToRupeeText(Math.abs(paise)).split('.');
  const grouped = new Intl.NumberFormat('en-IN').format(BigInt(whole));
  return fraction === '00' ? grouped : `${grouped}.${fraction}`;
}

@Component({
  selector: 'app-retailer-details',
  standalone: true,
  imports: [DatePipe, PaisePipe, NzIconModule, NzPopconfirmModule],
  templateUrl: './retailer-details.component.html',
  styleUrl: './retailer-details.component.scss',
})
export class RetailerDetailsComponent {
  materialService = inject(MaterialService);
  transactionService = inject(TransactionService);
  retailerService = inject(RetailerService);

  @Input() retailerDetailGroups: MaterialDetailGroup[] = [];
  @Input() retailerName = '';
  @Input() retailerId: number | null = null;

  @Output() deleteMaterialEvent = new EventEmitter<number>();
  @Output() openDrawerEvent = new EventEmitter<Material>();

  async shareRetailerLedger(retailerId: number) {
    const retailer = await this.retailerService.getRetailer(retailerId);
    if (!retailer) return;
    const retailerName = retailer.name;

    // 1. Fetch both Materials and Ledger Payments for this specific retailer
    const [materials, transactions] = await Promise.all([
      this.materialService.getFilteredMaterials({
        retailerIds: [retailerId],
      }),
      this.transactionService.getFilteredTransactions({
        receiverPartyIds: [retailer.partyId],
      }),
    ]);

    // 2. Calculate Totals
    const totalBilled = sum(materials, (m) => m.totalPricePaise);
    const totalPaid = sum(transactions, (t) => t.amountPaise);
    const dueAmount = subtract(totalBilled, totalPaid);

    // 3. Merge and Sort chronologically for the statement table
    const timeline = [
      ...materials.map((m) => ({
        date: m.deliveryDate,
        desc: `${m.materialName} (${m.qty})`,
        bill: m.totalPricePaise,
        paid: 0,
      })),
      ...transactions.map((t) => ({
        date: t.dateTime,
        desc: `Payment (${t.providerName})`,
        bill: 0,
        paid: t.amountPaise,
      })),
    ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    // 4. Map to Array format for autoTable
    const tableBody = timeline.map((item) => [
      new Date(item.date).toLocaleDateString('en-IN'),
      item.desc,
      item.bill > 0 ? `Rs. ${formatRupees(item.bill)}` : '-',
      item.paid > 0 ? `Rs. ${formatRupees(item.paid)}` : '-',
    ]);

    // 5. Initialize PDF Document
    const doc = new jsPDF();

    // Header Text
    doc.setFontSize(18);
    doc.text(`Account Statement: ${retailerName}`, 14, 20);
    doc.setFontSize(11);
    doc.setTextColor(100);
    doc.text(
      `Date Generated: ${new Date().toLocaleDateString('en-IN')}`,
      14,
      28,
    );

    // Financial Summary
    doc.setTextColor(0);
    doc.text(`Total Bill: Rs. ${formatRupees(totalBilled)}`, 14, 38);
    doc.text(`Total Paid: Rs. ${formatRupees(totalPaid)}`, 14, 44);

    const dueText =
      dueAmount < 0
        ? `Advance Given: Rs. ${formatRupees(dueAmount)}`
        : `Outstanding Due: Rs. ${formatRupees(dueAmount)}`;
    doc.setFont('helvetica', 'bold');
    doc.text(dueText, 14, 50);

    // 6. Generate Table
    autoTable(doc, {
      startY: 56,
      head: [['Date', 'Description', 'Bill Amount', 'Paid']],
      body: tableBody,
      theme: 'striped',
      headStyles: { fillColor: [39, 39, 42] }, // Tailwind neutral-800 to match your app
    });

    // 7. Trigger Native iOS Share Sheet
    const pdfBlob = doc.output('blob');
    const file = new File([pdfBlob], `${retailerName}_Hisab.pdf`, {
      type: 'application/pdf',
    });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `${retailerName} Ledger`,
          text: `Here is the latest account statement (Hisab) for ${retailerName}.`,
        });
      } catch (err) {
        console.error('User cancelled or share failed:', err);
      }
    } else {
      // Fallback for desktop browsers
      doc.save(`${retailerName}_Hisab.pdf`);
    }
  }

  deleteMaterial(id: number) {
    this.deleteMaterialEvent.emit(id);
  }

  openDrawer(item: Material) {
    this.openDrawerEvent.emit(item);
  }
}
