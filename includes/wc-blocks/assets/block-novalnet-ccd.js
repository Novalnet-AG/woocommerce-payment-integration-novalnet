/**
 * Novalnet credit information for WooCommerce Checkout Blocks.
 */
(function ($, wpElement) {
    'use strict';

    const {createElement, useEffect, useRef} = wpElement;
    const contracts = new Map();
    const paymentTypes = {
        novalnet_invoice: 'INVOICE',
        novalnet_guaranteed_invoice: 'GUARANTEED_INVOICE',
        novalnet_instalment_invoice: 'INSTALMENT_INVOICE',
        novalnet_instalment_sepa: 'INSTALMENT_DIRECT_DEBIT_SEPA'
    };

    function requestContract(payload, mode, sendMail = false) {
        const {ajax_url, nonce} = window.wc_novalnet_block_ccd_data;
        const options = {processing_mode: mode};
        const data = {...payload, compliance: {ccd2: options}};
        if (mode === 'GENERATE') {
            options.document_type = 'SECCI';
            options.send_email = sendMail ? 1 : 0;
        } else {
            data.customer = {billing: payload.customer.billing};
        }
        return $.ajax({
            url: ajax_url,
            type: 'POST',
            dataType: 'json',
            data: {
                action: 'novalnet_secci_contract',
                nonce,
                request_data: JSON.stringify(data)
            }
        });
    }

    function contractData(response) {
        return response?.success === true && response.data?.result?.status === 'SUCCESS'
            ? response.data : null;
    }

    function getPayload(checkout, method, dueDate, cycle) {
        const {billingAddress = {}, cartTotal, currency} = checkout.billing || {};
        const email = (billingAddress.email || '').trim();
        const country = billingAddress.country;
        const amount = Number(cartTotal?.value);
        const paymentType = paymentTypes[method];
        const isInstalment = method === 'novalnet_instalment_invoice' || method === 'novalnet_instalment_sepa';
        if (!country || !currency?.code || !Number.isSafeInteger(amount) || amount <= 0) {
            return null;
        }

        const payload = {
            transaction: {amount, currency: currency.code, payment_type: paymentType},
            customer: {email, billing: {country_code: country}}
        };
        if (paymentType === 'INVOICE' && dueDate) {
            payload.transaction.due_date = dueDate;
        }
        if (isInstalment) {
            const cycles = Number(cycle);
            payload.instalment = {interval: '1m', cycles};
        }
        return payload;
    }

    function clearContract(method, contract) {
        if (contracts.get(method) !== contract) {
            return;
        }
        contracts.delete(method);
        contract.active = false;
        contract.evaluation?.abort();
        contract.requests.forEach(request => request.abort());
        contract.ccd?.destroy?.();
        contract.block.remove();
    }

    function createContract(method, key, data, language) {
        const block = document.createElement('div');
        block.id = method + '-ccd-info';
        block.hidden = true;
        const requests = new Set();
        const contract = {key, block, requests, active: true};
        contracts.set(method, contract);

        function generate(context, done, sendMail = false) {
            const {signal, email} = context;
            if (!contract.active || signal?.aborted) {
                done({status: 'FAILED'});
                return;
            }

            const requestData = sendMail && email
                ? {...data, customer: {...data.customer, email}} : data;
            const request = requestContract(requestData, 'GENERATE', sendMail);
            const abort = () => request.abort();
            requests.add(request);
            signal?.addEventListener('abort', abort, {once: true});
            request.done((response) => {
                if (!contract.active || signal?.aborted) {
                    return;
                }
                const responseData = contractData(response);
                const documents = responseData?.compliance?.ccd2?.documents;
                const pdfUrl = Array.isArray(documents)
                    ? documents.find(document => document?.document_type === 'SECCI')?.document_url
                    : null;
                if (sendMail && responseData) {
                    done({status: 'SUCCESS'});
                } else if (!sendMail && pdfUrl) {
                    done({status: 'SUCCESS', pdfUrl});
                } else {
                    done({status: 'FAILED'});
                }
            }).fail(() => {
                if (contract.active && !signal?.aborted) {
                    done({status: 'FAILED'});
                }
            }).always(() => {
                requests.delete(request);
                signal?.removeEventListener('abort', abort);
            });
        }

        contract.mount = () => {
            if (contract.eligible && !contract.mounted && block.isConnected) {
                try {
                    contract.mounted = contract.ccd.mountAll().some(entry => entry.mounted);
                    if (contract.mounted) {
                        block.hidden = false;
                        return;
                    }
                } catch (error) {
                    clearContract(method, contract);
                    return;
                }
                clearContract(method, contract);
            }
        };

        contract.evaluation = requestContract(data, 'EVALUATE').done(response => {
            const classification = contractData(response)?.compliance?.ccd2?.classification;
            if (!contract.active || classification === 'NON_CCD') {
                return;
            }
            if (classification !== 'CCD') {
                clearContract(method, contract);
                return;
            }

            try {
                contract.ccd = new window.NovalnetConsumerCreditDirective({
                    getFromCustomer: false,
                    billingEmail: data.customer.email,
                    language,
                    methods: [{
                        payment_type: data.transaction.payment_type,
                        blockSelector: '#' + block.id
                    }],
                    onCheckEligibility: (context, done) => done({status: 'SUCCESS', required: true}),
                    onFetchDocument: (context, done) => generate(context, done),
                    onSendMail: (context, done) => generate(context, done, true)
                });
                contract.ccd.checkEligibility(data.transaction.payment_type).then(({required}) => {
                    if (!contract.active) {
                        return;
                    }
                    if (!required) {
                        clearContract(method, contract);
                        return;
                    }
                    contract.eligible = true;
                    contract.mount();
                }).catch(() => clearContract(method, contract));
            } catch (error) {
                clearContract(method, contract);
            }
        }).fail(() => clearContract(method, contract));

        return contract;
    }

    window.NovalnetBlockCcd = function ({checkout, method, paymentDuration = 14, dueDate, cycle}) {
        const mountBlock = useRef(null);
        const isActive = !checkout.isEditor && checkout.activePaymentMethod === method;
        const isExempt = Boolean((checkout.billing?.billingAddress?.company || '').trim()) ||
            (method === 'novalnet_invoice' && paymentDuration <= 14);
        const payload = isActive && !isExempt ? getPayload(checkout, method, dueDate, cycle) : null;
        const language = window.wc_novalnet_block_ccd_data.language;
        const requestKey = payload ? JSON.stringify([language, payload]) : null;
        const isCalculating = Boolean(checkout.checkoutStatus?.isCalculating);

        useEffect(() => {
            if (!isActive) {
                return;
            }

            let contract = contracts.get(method);
            if (contract && contract.key !== requestKey) {
                if (isCalculating && !isExempt) {
                    return;
                }
                clearContract(method, contract);
                contract = null;
            }

            const host = mountBlock.current;
            if (!host || !requestKey || (!contract && isCalculating)) {
                return;
            }
            if (!contract) {
                const [contractLanguage, data] = JSON.parse(requestKey);
                contract = createContract(method, requestKey, data, contractLanguage);
            }
            if (!contract.active) {
                return;
            }

            host.appendChild(contract.block);
            contract.mount();

            return () => {
                if (contract.block.parentNode === host) {
                    contract.block.remove();
                }
            };
        }, [isActive, isCalculating, isExempt, method, requestKey]);

        const onCheckoutValidation = checkout.eventRegistration?.onCheckoutValidation;
        const {responseTypes} = checkout.emitResponse;
        useEffect(() => {
            if (!isActive || !requestKey || !onCheckoutValidation) {
                return;
            }

            return onCheckoutValidation(() => {
                const contract = contracts.get(method);
                const blocked = contract?.key === requestKey && contract.mounted &&
                    contract.ccd.canProceed(paymentTypes[method]) === false;
                return {type: blocked ? responseTypes.ERROR : responseTypes.SUCCESS};
            });
        }, [isActive, requestKey, method, onCheckoutValidation, responseTypes]);

        return isActive && requestKey ? createElement('div', {ref: mountBlock}) : null;
    };
})(window.jQuery, window.wp.element);