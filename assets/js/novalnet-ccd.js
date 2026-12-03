/**
 *
 * @category  JS
 * @package   Novalnet
 */

jQuery(document).ready(function($) {

    var contracts = new Map();
    var ccdMethods = ['novalnet_invoice', 'novalnet_instalment_invoice', 'novalnet_guaranteed_invoice', 'novalnet_instalment_sepa'];

    function canPlaceOrder() {
        var selectedMethod = $('input[name="payment_method"]:checked').val();
        var contract = contracts.get(selectedMethod);
        return !contract?.required || contract.ccd.canProceed(contract.paymentType);
    }

    function clearContract(method) {
        var contract = contracts.get(method);
        if (!contract) {
            return;
        }
        contracts.delete(method);
        contract.request?.abort();
        contract.ccd?.destroy?.();
        contract.infoBox?.remove();
    }

    function requestContract(requestData, mode, signal, sendMail =false) {
        if (signal && signal.aborted) {
            return $.Deferred().reject(null, 'abort').promise();
        }

        var options = {processing_mode: mode};
        var data = $.extend({}, requestData, {compliance: {ccd2: options}});
        if (mode === 'GENERATE') {
            options.document_type = 'SECCI';
            options.send_email = sendMail ? 1 : 0;
        } else {
            data.customer = {billing: requestData.customer.billing};
        }
        var request = $.ajax({
            url: wc_novalnet_ccd_data.ajax_url,
            type: 'POST',
            dataType: 'json',
            data: {
                action: 'novalnet_secci_contract',
                nonce: wc_novalnet_ccd_data.nonce,
                request_data: JSON.stringify(data)
            }
        });
        
        if (signal) {
            var abortRequest = function() {
                request.abort();
            };
            signal.addEventListener('abort', abortRequest, {once: true});
            request.always(function() {
                signal.removeEventListener('abort', abortRequest);
            });
            if (signal.aborted) {
                request.abort();
            }
        }

        return request;
    }

    function successfulContract(response) {
        var data = response && response.data;
        return response && response.success && data && data.result &&
            data.result.status === 'SUCCESS';
    }
    function addPaymentInfo() {
        var payment_type = $('input[name="payment_method"]:checked').val();
        if ($.inArray(payment_type, ccdMethods) !== -1) {

            var ccd_Payment_data = $('#' + payment_type + '_ccd_data').val();
            if (!ccd_Payment_data) {
                clearContract(payment_type);
                return;
            }
            var requestData;
            try {
                requestData = JSON.parse(ccd_Payment_data);
            } catch (error) {
                clearContract(payment_type);
                return;
            }
            if (!$.isPlainObject(requestData) || !$.isPlainObject(requestData.transaction)) {
                clearContract(payment_type);
                return;
            }
            if (!$.isPlainObject(requestData.customer)) {
                requestData.customer = {};
            }
            if (!$.isPlainObject(requestData.customer.billing)) {
                requestData.customer.billing = {};
            }
            requestData.customer.email = $('#billing_email').length
                ? $('#billing_email').val() : requestData.customer.email;
            requestData.customer.billing.country_code = $('#billing_country').length
                ? $('#billing_country').val() : requestData.customer.billing.country_code;

            var billingCompany = $('#billing_company').length
                ? $('#billing_company').val() : requestData.customer.billing.company;
            if ($.trim(billingCompany) ||
                (payment_type === 'novalnet_invoice' && Number(requestData.payment_duration || 14) <= 14)) {
                clearContract(payment_type);
                return;
            }

            requestData.transaction.amount = Number(requestData.transaction.amount);
            delete requestData.payment_duration;
            delete requestData.customer.billing.company;
            if (payment_type === 'novalnet_instalment_invoice' || payment_type === 'novalnet_instalment_sepa') {
                var cycle = Number($('#' + payment_type + '_period').val());
                requestData.instalment = {interval: '1m', cycles: cycle};
            } else {
                delete requestData.instalment;
            }
            if (payment_type !== 'novalnet_invoice') {
                delete requestData.transaction.due_date;
            }

            var paymentBoxSelector = '.payment_box.payment_method_' + payment_type;
            var key = JSON.stringify([wc_novalnet_ccd_data.language, requestData]);
            var contract = contracts.get(payment_type);
            if (contract?.key === key) {
                var currentPaymentBox = $(paymentBoxSelector)[0];
                var container = contract.infoBox?.[0];
                if (container && currentPaymentBox && container.parentNode !== currentPaymentBox) {
                    currentPaymentBox.appendChild(container);
                }
                return;
            }

            clearContract(payment_type);
            contract = {key: key, paymentType: requestData.transaction.payment_type};
            contracts.set(payment_type, contract);
            contract.request = requestContract(requestData, 'EVALUATE').done(function(response) {
                if (contracts.get(payment_type) !== contract) {
                    return;
                }

                var paymentBox = $(paymentBoxSelector);
                if (!successfulContract(response) || typeof NovalnetConsumerCreditDirective !== 'function' || !paymentBox.length) {
                    clearContract(payment_type);
                    return;
                }
                if (response.data.compliance?.ccd2?.classification !== 'CCD') {
                    return;
                }

                var paymentType = contract.paymentType;
                var infoBox = $('<div>', {id: payment_type + '-ccd-info', hidden: true}).appendTo(paymentBox);
                contract.infoBox = infoBox;

                try {
                    contract.ccd = new NovalnetConsumerCreditDirective({
                        getFromCustomer: false,
                        billingEmail: requestData.customer.email || '',
                        language: wc_novalnet_ccd_data.language,
                        methods: [{
                            payment_type: paymentType,
                            blockSelector: '#' + payment_type + '-ccd-info'
                        }],
                        onCheckEligibility: function (context, done) {
                            done({status: 'SUCCESS', required: true});
                        },
                        onFetchDocument: function (context, done) {
                            requestContract(requestData, 'GENERATE', context.signal).done(function(response) {
                                var documents = response?.data?.compliance?.ccd2?.documents;
                                var documentUrl = Array.isArray(documents)
                                    ? documents.find(function(document) { return document?.document_type === 'SECCI'; })?.document_url
                                    : null;
                                if (successfulContract(response) && documentUrl) {
                                    done({status: 'SUCCESS', pdfUrl: documentUrl});
                                } else {
                                    done({status: 'FAILED'});
                                }
                            }).fail(function() {
                                done({status: 'FAILED'});
                            });
                        },
                        onSendMail(details, done) {
                            var mailData = $.extend(true, {}, requestData);
                            if (details.email) {
                                mailData.customer.email = details.email;
                            }
                            requestContract(mailData, 'GENERATE', details.signal, true).done(function(response) {
                                done({status: successfulContract(response) ? 'SUCCESS' : 'FAILED'});
                            }).fail(function() {
                                done({status: 'FAILED'});
                            });
                        },
                        onChange: function(state) {
                            infoBox.trigger('novalnet_contract_change', [state]);
                        },
                        onError: function(error, context) {
                            infoBox.trigger('novalnet_contract_error', [error, context]);
                        }
                    });
                    contract.ccd.checkEligibility(paymentType).then(function(eligibility) {
                        if (contracts.get(payment_type) !== contract) {
                            return;
                        }
                        if (!eligibility.required || !contract.ccd.mountAll().some(function(method) { return method.mounted; })) {
                            skipCcd();
                            return;
                        }
                        contract.required = true;
                        infoBox.prop('hidden', false);
                    }).catch(skipCcd);
                } catch (error) {
                    skipCcd();
                }
            }).fail(skipCcd);

            function skipCcd() {
                if (contracts.get(payment_type) === contract) {
                    clearContract(payment_type);
                }
            }
        }
    }

    ccdMethods.forEach(function(method) {
        $('form.checkout').on('checkout_place_order_' + method + '.novalnetCcd', function() {
            if (!canPlaceOrder()) {
                return false;
            }
        });
    });

    document.addEventListener('submit', function(event) {
        if (event.target.id === 'order_review' && !canPlaceOrder()) {
            event.preventDefault();
            event.stopImmediatePropagation();
        }
    }, true);

    $(document.body).on(
        'change',
        'input[name="payment_method"]',
        addPaymentInfo
    );

    $(document.body).on('change', '#billing_email, #billing_country, #billing_company, #novalnet_instalment_invoice_period, #novalnet_instalment_sepa_period', addPaymentInfo);
    $(window).on('languagechange', addPaymentInfo);

    $(document.body).on('updated_checkout', addPaymentInfo);

    addPaymentInfo();
});
