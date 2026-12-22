<script setup lang="ts">
import type { PatientContract, QueueTicket } from '~/types/api'

/** 80 mm queue ticket for contract services. The parent adds `.print-area` to the copy that gets printed. */
const props = defineProps<{ contract: PatientContract; tickets: QueueTicket[] }>()
const { t } = useI18n()
const settings = useSettingsStore()
const { formatDateTime } = useDate()
const printedAt = new Date()
</script>

<template>
  <div class="mx-auto w-full max-w-[320px] rounded-lg border border-dashed border-accented bg-white p-5 font-mono text-[12px] leading-relaxed text-black">
    <div class="text-center">
      <p class="text-[15px] font-bold uppercase">{{ settings.hospitalName }}</p>
      <p>{{ formatDateTime(printedAt) }}</p>
    </div>
    <div class="my-2 border-t border-dashed border-black" />
    <p>{{ t('receipt.patient') }}:</p>
    <p class="font-bold">{{ personName(props.contract.patient, true) }}</p>
    <p>{{ props.contract.patient.patientCode }}</p>
    <template v-for="tk in props.tickets" :key="tk.id">
      <div class="my-3 border-t-2 border-dashed border-black" />
      <div class="text-center">
        <p class="text-[11px] uppercase tracking-widest">{{ t('receipt.queueNumber') }}</p>
        <p class="text-[40px] font-black leading-none tracking-tight">{{ tk.ticketNumber }}</p>
        <p class="mt-1 text-[14px] font-bold">{{ t('receipt.room', { room: tk.roomNumber ?? '—' }) }}</p>
        <p>{{ doctorName(tk.doctor) }}</p>
        <p class="text-[11px]">{{ tk.services.map((s) => s.name).join(', ') }}</p>
      </div>
    </template>
    <div class="my-3 border-t border-dashed border-black" />
    <p class="text-center font-bold">{{ t('contracts.paidByContract', { n: props.contract.contractNumber }) }}</p>
  </div>
</template>
