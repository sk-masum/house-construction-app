import { Pipe, PipeTransform } from '@angular/core';
import { formatPaise } from '../../core/money';

/** Formats integer paise like DecimalPipe: `{{ value | paise: '1.0-2' }}`. */
@Pipe({ name: 'paise', standalone: true })
export class PaisePipe implements PipeTransform {
  transform(paise: number | null | undefined, digitsInfo = '1.0-2'): string {
    const match = /^\d+\.(\d+)-(\d+)$/.exec(digitsInfo);
    return formatPaise(paise, match ? Number(match[1]) : 0, match ? Number(match[2]) : 2);
  }
}
